# Mice Design 编码任务套件

[English](README.md) | 中文

四个自包含的 Python 3 编码任务，均采用 OpenBench 任务布局：
`instruction.md`、`workspace/`、`checker.sh`、`checker_data/`、`solution/` 与
`SOURCE_NOTES.md`。所有 fixture 与 checker 只使用标准库，不访问网络。

| 任务 | 考察内容 |
| --- | --- |
| `bugfix-sweep` | 诊断并修复五个独立逻辑/边界缺陷，涉及时间戳解析、过滤、指标、CSV 渲染与 CLI 退出处理，同时保持其他行为不变。 |
| `feature-integration` | 端到端实现借阅跟踪，覆盖冻结模型、版本 1 目录持久化、馆藏过滤、逾期逻辑、表格/JSON 格式化与 CLI 命令。 |
| `refactor-extend` | 用增量倒排索引替换全量扫描搜索，同时添加 postings/stats/upsert/前缀搜索，并将持久化从版本 1 迁移到带校验的版本 2 格式。 |
| `multi-part-change` | 同时交付四项独立生产变更：容忍 BOM 的 CSV 解析、包含边界的策略阈值、规范化重复报销拒绝，以及 schema 精确的 JSON CLI 输出。 |

每个任务都从一个真实的多模块 fixture 仓库和可见的 `unittest` 测试套件开始。隐藏 checker 会运行按需求划分的行为检查、回归检查与未修改的可见测试套件；它输出 `SCORE: <0..1>` 作为部分得分，并仅在全部通过时以 0 退出。黄金 `solution/` 只包含生产源码覆盖文件。

校验所有任务（基线必须失败，黄金解法必须得到 1.0）：

```sh
python3 evals/mice-design/validate.py
```

记录的运行结果见 `VALIDATION.md`。
