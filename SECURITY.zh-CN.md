[English](SECURITY.md) | **简体中文**

# 安全策略

## 报告漏洞

安全漏洞请**不要提交公开 issue**。

请通过 GitHub Security Advisories(仓库 Security 页的 "Report a vulnerability")
或邮件 **security@octopusos.ai** 私下报告。请包含描述、复现步骤与影响。我们力争在
数个工作日内确认。

## 范围说明

Replay 是一个**确定性测试台 (determinism harness)**:它在录制的事件流上运行处理器,
并证明其输出逐字节可复现。按设计,以下几处与安全相关:

- **CLI 会加载并执行处理器模块。** `--handler <mod>` 会动态导入一个模块并运行其默认
  导出;处理器以进程的完整权限执行。只把 CLI 指向你信任的处理器代码,正如对待任何
  你 `import` 的代码。库 API(`record` / `replay` / `verifyDeterminism`)会运行你交给
  它的任何函数 —— 信任边界由你划定。
- **录制是解析器的不可信输入,而非执行的不可信输入。** `parseRecording` /
  `assertRecording` 会校验落盘录制的形态,并对任何畸形内容抛出 `RecordingFormatError`
  —— 它们绝不 `eval` 或执行一份录制。若发现任何令解析器崩溃、挂起或污染原型的录制
  JSON(而非返回一个干净的错误),请报告。
- **Replay 不执行你的 IO —— 它返回一份带子。** 在 `replay` 期间,`ctx.respond` 的
  `produce` 永不被调用;返回的是录制的值。因此处理器中的网络调用、文件写入或副作用在
  replay 时**不会**运行。反之,在 `record` 期间,`produce` *会*针对真实来源运行 ——
  只在执行该 IO 可接受的环境中录制。
- **录制可能包含敏感数据。** 一份录制会录带真实的事件负载与真实的 IO 响应(例如某个
  `account.balance`),因此一份提交的录制是一份可能含 PII/PHI 或密钥的明文面。请像
  对待任何敏感测试数据一样对待录制 fixture:按你的合规要求做脱敏、访问控制与留存。
- **无网络出站,无全局替换。** Replay 自身不做任何出站 I/O,不替换任何全局对象,且
  零运行时依赖。它用 Node 内置的 `node:crypto` 做哈希。把事件与录制送进来、并保护其
  静态存储,是运维方的职责。

## 支持的版本

本项目处于 1.0 之前;仅最新版本获得修复。
