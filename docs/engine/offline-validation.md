# M7 离线验证与历史数据

在项目根目录完成 `bun run build:engine` 后，可独立执行下表命令。默认写入 `.engine/validation/`，也可用 `--out <目录>` 单独保存一次结果。仓库中的录像、配装和已发布报告保留原样。测试不依赖任何旧程序或旧引擎目录。

| 命令 | 主要输出 | 复核对象 |
| --- | --- | --- |
| `bun run impact` | mechanics.json | 17 个固定场景、历史消融与生产版本的逐种子差值 |
| `bun run validate:video` | results.json、results.md | 三个独立片段的自然试验、单击及爆发次数 |
| `bun run validate:recording` | recording.json、team.txt、calibrated.txt、revised.txt | 73.29 秒原片、历史版本和两个独立的校准对照 |
| `bun run validate:timing` | recording-timing.json | 辉域周期、前摇、取消和提前 4 帧的敏感度 |
| `bun run validate:gaps` | checks.json | 未匹配击、额外击及逐个打开的时序假设 |
| `bun run validate:cross` | recording-cross.json | 跨片附着、协同、接球与反应计数 |
| `bun run validate:hits` | audit.json | P1 的逐击记录、离线判暴与独立的自然对照 |
| `bun run validate:energy` | energy.json、energy.md | 历史能量账本、西风与接球条件 |
| `bun run validate:policy` | policy.json | 固定轴与历史自适应策略的训练、原始及留出样本 |

生产程序按原始输入重放。批量审计和离线实验在临时目录编译同一模块的 `axis_audit` 构建。每个种子新建模拟器，批量命令拒绝录像开场层数和强制判暴。单次录像实验按帧、目标、角色、技能绑定一次标记，仍消费原随机数。当前部署没有读取这些标记、修改时序和加载旧程序的入口。保留用户原有辉域周期设置，默认 4000 毫秒。录像中的 3910 毫秒与修订动作仅用于单列对照。

## 固定场景比较

历史场景取自项目 `684b709` 的 `scripts/impact/scenarios.ts` 和集中爆发策略。旧 `examples/mechanics.json` 的 17 个输入摘要都与该版本生成的配置不符，不能直接把报告中的旧均值与新程序配对。保留已发布文件，另将实际使用的配置、程序 SHA-256 和有序样本存入 `examples/validation/history/`。

- `impact.json.gz` 是 gzip 压缩的 JSON。10 个只读消融程序各自处理对应配置，共 64 组，每组 160 个种子，合计 10240 条记录。`before`、`after` 沿用该次历史消融定义。达妮卡的 90%、110% 动画速度和零间隔对照单独比较当下实现。
- `baseline.json` 使用迁移前项目 `684b709` 的 KQMSim 生产程序。对每个场景运行种子 730001 至 730160，完整保留 2720 个 DPS。旧程序仅导出批量汇总，因此每个种子以 1 次迭代保存，再用同配置的 160 次整批均值交叉检查。除迭代次数外，配置逐字未动。
- `scripts/impact/scenarios.ts` 载入前校验文件摘要、每份配置摘要、种子范围与观测完整性。输出中 `baseline → axis` 表示本次迁移差异，`after → baseline` 代表消融版本与迁移前生产程序之间既有的差异。报告同时包含配对均值差、95% 区间、不同种子数量及最大绝对差。

运行 `bun run impact --exact` 会在保存报告后逐场检查种子和 DPS，任何差异都使命令失败。在 M5c 和 M10 上复跑时，17 个场景共 2720 个种子的 DPS 逐项等于迁移前生产基线，最大绝对差为 0。此处不覆盖交接包的 22 队或其他录像场景。

## 录像差异

73.29 秒原片的三次六命追击、解封和未配对击详见[时序与原片复核](axis-timings.md)。独立对照保留研究时的开场条件、暴击、能量与时序分组。结果可与已发布的 `examples/validation/` 记录分别核对，不用筛选种子或改写主轴。

达妮卡对照片段使用种子 730003。M3d 分离了柔风游弦反应加成与触发状态的键，取消未叠满时误享的 24% 反应加成。首差出现在 F375 的战技持续星超导，反应加成 0.74 → 0.50，伤害 3963.2450 → 3416.5905。相同 160 个动作与 28 个标注命中保持原帧，单次 DPS 从 320056.62 降至 314512.49，逐击加权绝对百分比误差从 0.04291% 增至 0.85682%。保留这项偏差。冰神和星扩散对照片段的对应单次自然 DPS 各为 144342.44 和 178280.49，保持原值。

`validate:video` 的历史列引用 `examples/validation/results.json` 中更早的 `video` 分组。该组与迁移前生产程序另有历史差异。种子 730001 至 730160 的当前均值为冰神 130003、达妮卡 319186、星扩散 176180。星扩散另有按 720p 录像校正起手的 `recorded` 脚本，均值 178958，见[说明](../../examples/validation/swirl.md#校正后的复跑脚本)。旧录像条件下的历史重放逐击对照、自然重放及强制判暴分别测试。录像结论来自已有逐击抄录，未新增实机证据。奥黛塔突破天赋的层数转移后来按录像延后 8 帧，已发布的数值由离线开关 `oldTransfer` 复现，见[说明](../../examples/validation/swirl.md#层数转移延后-8-帧)。
