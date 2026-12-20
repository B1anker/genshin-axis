# Axis 战斗引擎来源

- KQM-git/kqmsim 9ce7ab83049dbabffbb456e9a29ada595f8e96c2 提供 go.mod、go.sum、internal、pkg 与 LICENSE。保留 github.com/genshinsim/gcsim 模块路径与生成表。未导入上游网站、部署及命令行程序。
- genshinsim/gcsim v2.52.1 f562f01bdb2e4caadcf0ce70faf0a0a03aa79a3b 提供部分武器、沃雅妮莎与风旋实现、名称数据和后续独立修复。许可另见仓库 licenses。
- 应用基准为 B1anker/genshin-axis 684b709b301181f353eed7f3f15ab9378f83fba0。首次导入后的下一提交保留当时实际编译的 98 项源码差异，包含春潮、注册表、时间轴、能量、封存及反应校准。各文件摘要、上游提交处置和验证记录见 ../docs/engine。

升级时按领域从锁定的上游提交审查变动，分别验证生成数据、动作、结算、面板和固定队伍。不要整体覆盖本地时间轴校准或复用预览分支。
