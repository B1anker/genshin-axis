# 原生引擎迁移记录

## M0 固定输入与旧程序

2026-12-20 核对远端 main 为 684b709b301181f353eed7f3f15ab9378f83fba0，PR #2 为 1293bc68b25f86c7fabfeb8efd069c7016497848。用两个独立的 Git 导出目录分别重建交接点 beb382a63ebbca0af810840aa01f5d77e3d71935 和 main。后者更新了构建校验、运行时、比较器、测试及界面。data 和 examples 无差异，原片、手法及历史实验可从该 main 提交完整恢复。

Go 1.27.0 darwin/arm64，Bun 1.4.5。两版程序分别具有相同 SHA-256。

|程序|SHA-256|
|---|---|
|K run|ae71570505342839441950ec12ee5956d4e9eaf0cf66be73b4c5357da89446ca|
|K observe|b0d81cdc4de342c60fce7373304337a9d92b1386970cc3bccaad8e84737c4a35|
|G run|caf31ce31aa1bb7613e9992a44b53d8699cf4ab789b7f316129d5a97bae4e273|
|G observe|6507bd2d12045a0fdfc1be5ad75e1097cd4b7f4de2f18886966cd9fcf263429d|

在交接包的独立上游 Git 库执行 python3 verify.py，核对了 commits.tsv 全部 120 条 G 和 174 条 K 的完整 SHA、父提交、文件计数、88 个冲突及 22 个输入摘要。按最终树合并同一功能的中间提交，排除项和合并记录不重复应用。

- teams.tsv 标明原路由。inputs 每队固定 60 秒、两线程、种子 1 至 160，保留原始文本。全程禁用自动搜索。
- check.py 只读取外部旧程序。两版 K 的 results.tsv 与交接包逐字节相同，含 22 队均值、标准差和种子 1 的 5,247 次命中、计算项、动作、能量及 Q 决策和资源记录。standard.tsv 单列原路由的 17 队 G，两版也一致。其余 5 队只测 K。
- bun docs/engine/audit.mjs /path/to/observe 160 生成逐种子摘要。传入 axis 文件时默认执行 replay，末尾追加 sample 可比对关闭额外追踪的路径。按事件原序独立记录伤害、判暴前数值、暴率、暴伤、判暴结果、动作、能量、附着及帧末面板。仅规范化对象键序，不重排事件。

## M1 原样迁入

- 裸模块 internal、pkg 的 Git 树与 K 上游相同，核心战斗和动作帧测试通过。一次性在迁移目录校验 132 个原始、150 个运行器、156 个记录器文件的 SHA-256，包括 16 个两次修改的公共路径。只写入生产的 80 改、18 新增。
- go build -buildvcs=false -mod=readonly -trimpath 编译运行器，另在临时目录还原记录器。两个二进制与 M0 的 K 程序分别逐字节相同，check.py 的全部输出也一致。
- tools/catalog/zh.json 取自 main 的中文目录，保留 G 的顺序、K 的追加项和春潮。bun run catalog 从 Go 类型表生成 136 角色、255 武器、57 套装、10 敌人，与 main 的 public/catalog.json 逐字节一致。G097 不批量覆盖未使用的怪物或倍率。
