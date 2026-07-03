[English](DESIGN.md) | **简体中文**

# Replay —— 架构与契约

状态:**v0.1** · 负责人:Replay · 最后更新:2026-07-03

这是权威设计文档。代码是*依照*本规范编写的。两者若有冲突,以本文档为准 —— 请先在
此修正,再改代码。

---

## 1. Replay 是什么

**Replay 让每一次事故 (incident) 都逐字节可复现。** 它是一个面向受治理事件流的
*确定性测试台 (determinism harness)*:它冻结每一个不确定性来源 —— 时钟、随机性与
外部 IO —— 使一个**只经由 `ReplayContext`** 读取它们的处理器回放出逐字节一致的转录,
在任何机器上、永远如此。

```
Scenario (日志 / fixtures) → record → Recording ── replay ──▶ Transcript
                                          └────── verify ─────▶ 通过 / 分歧
```

你从一次真实事故中捕获一份黄金**录制** —— 输入事件流,加上处理器从时钟、RNG 与网络
消费的每一个值。之后你把这份录制经由(可能已变更的)处理器重跑;若转录哈希不同,
verify 会报告第一处分歧的输出,并给出期望值与实际值。

### 1.1 一个确定性测试台,而非 JSONL 读取器

最重要的定性:**价值在于冻结,而非读取。** `fromJsonl` 是针对最常见输入形态的便利
适配器,大概四十行。若 Replay 只是"一个读日志并对每行运行一个函数的东西",那它就是
一个 `for` 循环,且什么也证明不了 —— 只要处理器读了 `Date.now()`,第二次运行就可能与
第一次不同。

让 Replay 有用的,是它捕获并重新物化了不确定性的*全部三个*通道 —— 时间、随机性与 IO
—— 然后对输出以规范方式定义相等性。正是这一点,把"我把日志跑了两遍"变成"这份录制是
一份黄金 fixture,任何未来运行都必须复现其哈希,否则带定位失败"。测试台是本质;读取器
只是细节。

### 1.2 它*不是*什么(强制边界)

Replay 绝不、也永远不会:

- **替换全局对象或拦截 IO。** 它不 monkeypatch `Date`、`Math`、`fetch` 或定时器。
  确定性靠处理器经由 `ReplayContext` 读取来达成,而非在运行时背后设陷阱。
- **为用户代码提供沙箱。** 处理器以完整权限运行(见 `SECURITY.md`)。
- **判断正确性。** Replay 回答"这个输出*可复现*吗?",绝不回答"这个输出*对*吗?"。
  它是回归神谕 (regression oracle),而非规范检查器。
- **依赖它所验证的系统。** 对 Observe、Runtime、Blackboard 或它所验证的任何包零依赖(唯一依赖是共享的 `octopus-evidence` 原语)。边界是
  `Handler` 签名与 JSON 事件形态(见 §7)。

### 1.3 独立性

零第三方依赖 —— 唯一的运行时依赖是一方的 `octopus-evidence` 原语(共享的规范化哈希),其本身零依赖。本包在没有任何其他东西的情况下
可端到端构建、测试与运行;哈希使用 Node 内置的 `node:crypto`。边界是 `Handler` /
`ReplayContext` 契约,而非任何运行时 SDK。

---

## 2. 流水线 (pipeline)

每一阶段都是单向边界;数据只向前流动。

```
日志 / fixtures
   │  fromJsonl | fromEvents | fromWebhookFixtures
   ▼
Scenario  { events[], clock?, random?, responses?, meta? }      ── 裸 或 冻结
   │  record(scenario, handler, opts?)     ── 运行处理器,录带不确定性
   ▼
Recording { meta, events[], clock[], random[], responses{}, transcript{ entries[], hash } }
   │  replay(recording, handler)           ── 在冻结带子下重跑(纯)
   ▼
Transcript { entries[], hash }
   │  verifyDeterminism(recording, handler) → diffTranscripts(recorded, replayed)
   ▼
VerifyResult { ok, expectedHash, actualHash, divergence? }
```

1. **Scenario。** 可复现的输入:一份有序的 `events[]`,外加可选的冻结 `clock` /
   `random` / `responses` 带子。源适配器产出*裸* scenario(仅事件);
   `toScenario(recording)` 产出*冻结*的。
2. **Record。** `record` 在事件上运行处理器,给每个事件一个 `ReplayContext`。裸
   scenario 针对真实来源运行(`Date.now` / `Math.random`,或注入的 `RecordSources`),
   并录带每个消费的值;冻结 scenario 从它自己的带子重新物化。结果是一份 `Recording`
   —— scenario 加上它产出的 `Transcript`。
3. **Replay。** `replay` 在一个由录制带子构建的 `FrozenSession` 下重跑处理器。它不
   触碰真实时钟、RNG 或网络 —— 转录是 `(recording, handler)` 的纯函数。
4. **Verify。** `verifyDeterminism` 回放并经由 `diffTranscripts` 把回放转录与录制的
   黄金转录比较,返回两个哈希与第一处 `Divergence`(若有)。

---

## 3. `ReplayContext` 契约 —— 核心纪律

这是承重规则,也是测试台之所以奏效的原因。

处理器是 `(event, ctx: ReplayContext) => output`。它所需的每一个不确定性输入都
**必须**经由 `ctx`:

- **`ctx.now(): number`** —— 墙上时钟读数,毫秒。record 时读取真实/注入的时钟并录带;
  replay 时返回下一个录带的时间戳。
- **`ctx.random(): number`** —— `[0, 1)` 内的值。同样形态:record 时录带,replay 时
  从带子返回。
- **`ctx.respond(key, produce): Promise<T>`** —— 一次外部 IO 调用。record 时
  `produce()` 运行且其结果按 `key` 录带。replay 时**返回录带结果,`produce` 永不被
  调用** —— 因此网络调用、慢查询或副作用在 replay 时不会发生。
- **`ctx.seq`** —— 当前事件的 0 基下标,用于诊断。

**把纪律讲明白:** 一个直接读 `Date.now()`、`Math.random()` 或真实网络、而不经由 `ctx`
的处理器逃离了测试台。那个值从未被录带,因此 replay 时处理器看到的值与 record 时*不
同*,转录便产生分歧 —— 其原因与你要测试的那处变更毫无关系。把所有不确定性都经由
`ctx`,replay 便精确;把一部分绕开它,replay 便毫无意义。这不是风格偏好;它是逐字节可
复现的前提条件。

### 3.1 过度读取是信号,而非崩溃

不确定性是*跨整个运行*消费的,而非按事件 —— 游标是共享的。`FrozenSession` 给每个事件
发放一个新上下文,但推进同一组带子游标。若处理器读取的*多于*录制 —— `now()` 或
`random()` 调用次数更多,或对一个已耗尽(或未知)的 key 调用 `respond` —— 冻结上下文
会抛出 `DeterminismError`。这不是 Replay 的 bug:它意味着处理器的行为以录制无法复现的
方式变了。Verify 捕获该 `DeterminismError` 并把它报告为一处分歧(见 §6),因此单次
`verifyDeterminism` 调用会统一地归类*每一种*漂移 —— 变了的输出、变了的输出数量,以及
变了的不确定性足迹。

---

## 4. 规范哈希 —— 相等性基石

"逐字节可复现"只有针对**规范**形态才有意义。键序、空白与数字格式绝不应影响两份转录是否
"相同"。`src/hash.ts` 提供该基石:

- **`stableStringify(value)`** —— 确定性 JSON:每一*层*的对象键都按序输出,因此逻辑相等
  的值总是产出相同文本。它以 `TypeError` **拒绝** JSON 无法忠实往返的内容 —— 非有限
  数值、`undefined`、函数与环。因此一次"成功"的哈希绝不掩盖静默的数据丢失。
- **`canonicalHash(value)`** —— 该编码的 SHA-256(十六进制)。转录哈希是
  `canonicalHash(entries)`。
- **`canonicalEqual(a, b)`** —— 经由同一编码的深度相等,因此 diff 绝不会与哈希不匹配
  相矛盾。`diffTranscripts` 用 `canonicalEqual` 比较 entries;哈希以同样方式计算。
- **`cloneJson(value)`** —— 一次深克隆,同时断言该值可规范化。`record`/`replay` 会经由
  它克隆每个处理器输出与每个录带的 IO 值,因此返回非 JSON 的处理器在捕获时就失败,而非
  静默地留到之后。

由于相等、哈希与克隆全都经由同一个编码器,"相等"、"同哈希"与"已安全存储"是同一个谓词。
系统中任何地方都不存在第二种相等性概念。

---

## 5. 录制格式

一份 `Recording` 序列化为带 `RECORDING_VERSION = "1"` 的美化打印 JSON,适合作为
fixture 提交。形态:

```jsonc
{
  "meta": {
    "recordingVersion": "1",              // 必须等于 RECORDING_VERSION,否则解析失败
    "id": "incident-4211",                // 稳定 id(默认:events 的哈希)
    "createdAt": "2026-07-03T00:00:00.000Z",
    "note": "three charges captured from production"   // 可选
  },
  "events":  [ { "seq": 0, "event": { "amount": 300 } }, … ],   // 输入流
  "clock":   [ 1751500800000, 1751500801000, … ],               // ctx.now()   的值,调用顺序
  "random":  [ 0.63…, 0.11…, … ],                               // ctx.random() 的值,调用顺序
  "responses": { "account.balance": [ 700, 0, 950 ] },          // ctx.respond() 结果,按 key、按序
  "transcript": {
    "entries": [ { "seq": 0, "output": { "approved": true, … } }, … ],
    "hash": "a1b2c3…"                     // 覆盖规范化 `entries` 的 SHA-256
  }
}
```

- **`serializeRecording`** 美化打印它(2 空格缩进)。
- **`parseRecording`** 解析并校验,对非法 JSON 或任何形态错误抛出 `RecordingFormatError`。
- **`assertRecording`** 校验一个已解析的值。它检查:`meta` 有字符串 `recordingVersion`
  (等于 `"1"`)与 `id`;`events` 是 `{ seq: number, event }` 的数组;`clock` 与
  `random` 是*有限*数值的数组;`responses` 是数组构成的对象;`transcript` 有一个
  `{ seq: number, output }` 的 `entries` 数组与一个字符串 `hash`。

带子是*按位置*的:`clock[i]` 是整个运行中第 i 次 `now()` 调用,`responses[key][j]` 是
第 j 次 `respond(key, …)` 调用。这正是过度读取可被检测的原因 —— 游标只是越过了一个
已知长度数组的末端。对该落盘形态的任何更改都要提升 `RECORDING_VERSION`,并同步更新
`assertRecording` 与本文档。

---

## 6. 校验与分歧

`verifyDeterminism(recording, handler)` 是测试台的头号操作:

1. `replay` 该录制经由处理器。若它抛出 `DeterminismError`(处理器过度读取了带子),
   返回 `{ ok: false, expectedHash, actualHash: "", divergence: { seq: -1, kind:
   "output", detail: <message> } }` —— 把过度读取归类为一处分歧,而非向上传播。
2. 否则 `diffTranscripts(recorded, replayed)` 找出第一处不同,结果为
   `{ ok, expectedHash, actualHash, divergence? }`。

一个 `Divergence` 带一个 `kind`:

- **`output`** —— 某个 `seq` 处的输出不同(`expected` 对 `actual`)。
- **`missing`** —— replay 产出的输出比录制*少*(某个事件停止发出输出)。
- **`extra`** —— replay 产出的输出比录制*多*。
- **`count`** —— 为其他调用方呈现的数量级不匹配预留。

`diffTranscripts` 按序扫描并返回*第一处*分歧,因此 verify 总是指向最早可观察到的变更。
`diffRecordings(a, b)` 直接比较两份录制的转录(例如修复前/后),`formatDivergence` 为
CLI 输出渲染一行简短、带预览的文本。

---

## 7. Replay 如何在不依赖受治理核心的情况下验证它们

Replay 存在的意义,是证明 Observe、Runtime 与 Blackboard 在跨越一次变更时对同一事故的
行为不变。然而它对它们中的任何一个都**零依赖**。两者如何同时成立:

- **边界是 `Handler` + JSON 事件形态。** 你通过写一个*包裹*核心的薄处理器 ——
  `(event, ctx) => runCore(event, ctx)` —— 来验证一个受治理核心,其中核心经由 Replay
  提供的 `ctx` 读取它的时钟/RNG/IO。Replay 绝不导入核心;它只调用你给它的处理器并对
  输出做哈希。核心也不依赖 Replay 的任何东西;它只需让自己的不确定性经由一个注入的接缝
  到达,而包裹器把该接缝连到 `ctx`。
- **这一反转就是全部设计。** 若 Replay 导入 Observe 去"回放观测",它便会分叉成 Observe
  语义的第二份、会漂移的副本,而它的"安全"最终会与真实的不一致。相反,Replay 保持为一个
  在不透明函数之上的纯测试台:它懂得如何冻结时间/RNG/IO、如何对 JSON 做哈希,而对任何
  特定处理器计算什么一无所知。一个核心行为的唯一事实源留在那个核心里;Replay 只证明该
  行为没*变*。
- **这使它成为测试/证明基础设施,而非运行时组件。** 录制是 fixture;`verifyDeterminism`
  是一句断言。它运行在 CI 与测试文件里,完全在生产路径之外。

依赖方向很重要:核心(或其测试)依赖 Replay,而非反过来。运行时,Replay 不在任何东西的
下游,也不在任何东西的上游 —— 它是你对准一个处理器的一枚透镜。

---

## 8. 源、确定性辅助与 CLI

### 8.1 源适配器 (`src/sources/`)

- **`fromJsonl(text, { select?, meta? })`** —— NDJSON/JSONL,每个非空行一个事件;
  `select(line, i)` 拆出事件(默认:整行)。畸形行抛出指明行号的 `RecordingFormatError`。
- **`fromEvents(events, meta?)`** —— 直接从数组构造裸 scenario。
- **`fromWebhookFixtures(fixtures, { wrap?, meta? })`** —— 确定性地排序投递(两个被比较
  的 fixture 都有 `receivedAt` 时按它,否则按稳定的输入顺序)并各发出一个事件;当处理器
  检视投递元数据时,`wrap` 保留 `{ id?, headers?, payload }`。从磁盘读取 fixture 是调用
  方的职责 —— 该适配器是纯数据进/数据出。

三者都返回*裸* scenario:录制它们一次以捕获冻结带子。

### 8.2 确定性辅助

- **`seededRandom(seed)`** —— 一个 mulberry32 PRNG;相同种子产出相同序列,独立于平台
  RNG。
- **`steppingClock(start, step = 1000)`** —— 从 `start` 起,每次调用步进 `step` 毫秒。
- **`sequenceClock(times)`** —— 依次返回每个时间戳,耗尽时抛错,使过度读取的测试大声
  失败。

它们作为 `RecordSources` 驱动 `record`,因此一份录制的捕获可以完全不触碰墙上时钟或平台
RNG —— 对自洽的测试与示例至关重要。

### 8.3 CLI (`src/cli.ts`)

```
octopus-replay record <scenario> --handler <mod> [-o out] [--seed N] [--clock-start MS] [--clock-step MS]
octopus-replay verify <recording> --handler <mod>
octopus-replay run    <recording> --handler <mod>
octopus-replay diff   <a> <b>
```

处理器模块**默认导出** `(event, ctx) => output`(命名导出 `handler` 亦被接受)。
scenario 输入可以是 `.jsonl`/`.ndjson` 日志、`.json` 事件数组,或一个 scenario 对象。
`record` 以换行结尾的美化 JSON 写出;`--seed` / `--clock-start` / `--clock-step` 注入
确定性来源(并在时钟被固定时把 `createdAt` 钉到纪元时刻,使输出可复现)。**退出码:**
`0` 正常 · `1` 分歧 / 校验失败 · `2` 用法或 IO 错误。顶层抛出的错误在 stderr 上以
`fatal:` 呈现,退出码 `2`。

---

## 9. 模块布局 (`src/`)

| 模块                | 职责 |
| ------------------- | ---- |
| `types.ts`          | 核心契约:`Scenario`、`Recording`、`Transcript`、`ReplayContext`、`Handler`、`Divergence`、`VerifyResult`、`RECORDING_VERSION`。 |
| `harness.ts`        | `record`、`replay`、`toScenario`、`RecordOptions`。 |
| `verify.ts`         | `verifyDeterminism`、`diffTranscripts`、`diffRecordings`、`formatDivergence`。 |
| `context.ts`        | `CaptureSession`(录带真实来源)与 `FrozenSession`(回放带子,过度读取时抛错)。 |
| `hash.ts`           | `stableStringify`、`canonicalHash`、`canonicalEqual`、`cloneJson`,以及 `JsonValue` 类型。 |
| `random.ts`         | `seededRandom`(mulberry32)。 |
| `clock.ts`          | `steppingClock`、`sequenceClock`。 |
| `recording.ts`      | `serializeRecording`、`parseRecording`、`assertRecording`。 |
| `sources/jsonl.ts`  | `fromJsonl`、`fromEvents`。 |
| `sources/webhook.ts`| `fromWebhookFixtures`。 |
| `errors.ts`         | `DeterminismError`、`RecordingFormatError`。 |
| `cli.ts`            | 参数解析、处理器/scenario 加载、命令分派、退出码。 |

---

## 10. 有意的限制

- **可复现性,而非正确性。** 一次通过的 verify 证明输出没*变*,而非它们*对*。Replay 是
  回归神谕;处理器*应当*做什么的规范存在于别处。
- **需要处理器侧的纪律。** Replay 无法强迫处理器把不确定性经由 `ctx` —— 一个直接读
  `Date.now()` 的处理器就会分歧。测试台呈现漂移;它不阻止错误的发生。(这是有意的边界:
  不做全局替换,§1.2。)
- **仅 JSON 的 I/O。** 事件、输出与录带的 IO 值必须是可规范化的 JSON。非有限数值、
  `undefined`、函数与环在捕获时即被拒绝,按设计(§4)。
- **IO key 是处理器的契约。** `ctx.respond` 以处理器选择的字符串为键;一个跨运行不稳定
  的 key(例如内嵌一个真实时间戳)会在 replay 时对不齐。key 应是事件的确定性函数。
- **按位置的带子假定稳定的调用顺序。** 确定性由处理器消费不确定性的*顺序*定义。一个在
  record 与 replay 之间重排其 `now()`/`random()`/`respond` 调用的处理器,会被正确地视为
  一处变更。
