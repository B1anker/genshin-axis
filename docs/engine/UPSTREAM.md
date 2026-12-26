# Axis 战斗引擎来源

- KQM-git/kqmsim 9ce7ab83049dbabffbb456e9a29ada595f8e96c2 提供早期数据表、角色机制实现与许可声明。未导入上游网站、部署及命令行程序。
- genshinsim/gcsim v2.52.1 f562f01bdb2e4caadcf0ce70faf0a0a03aa79a3b 提供部分武器、沃雅妮莎与风旋实现、名称数据和后续独立修复。许可另见仓库 [licenses](../../licenses/)。
- 应用历史基准为 B1anker/genshin-axis 684b709b301181f353eed7f3f15ab9378f83fba0，早期迁移、上游提交处置和验证记录见 [README.md](README.md)；现生产引擎已完整迁移至 [rust/](../../rust/)。

升级或校准机制时，请分别验证生成数据、动作、结算、面板、冻结队伍与实机录像回归，不要整体覆盖本地时间轴校准。
