# 自动排轴对照实验

使用 gcsim v2.52.1，固定示例配装和战斗条件。旧版与新版分别用默认搜索选轴，每套模拟 48 场，每场 60 秒。对每组入选的两个脚本，逐字核对角色、武器、圣遗物、开局能量、敌人和模拟参数一致，变化仅限起手人和后续动作。

再用同版 Go 模拟器的 `RunWithSeededConfig` 独立复测。每对脚本共用 480 个随机种子，顺序取自 `rand.NewSource(20261219).Int63()`，表中列出复测均值。页面日常搜索使用独立随机抽样。配装和战斗条件会影响结果，候选最高分也可能受抽样影响。小幅差异需要复核。

以下含 18 个预设、纯岩队和 4 种启动或站场设置。纯岩使用荒泷一斗、五郎、阿贝多、钟离的默认配装。未注明时满资源开局，自动选择站场角色。

| 队伍 | 旧版 DPS | 新版 DPS | 变化 | 本次入选手法 |
|---|---:|---:|---:|---|
| 火神融化 | 84,584 | 99,554 | 17.7% | 循环补能 · 错峰 70 帧 |
| 火神融化 · 固定玛薇卡 | 84,584 | 99,160 | 17.23% | 循环补能 · 错峰 75 帧 |
| 火神融化 · 零能量 | 69,155 | 79,580 | 15.07% | 循环补能 · 错峰 70 帧 |
| 雷神国家队 | 38,293 | 43,163 | 12.72% | 循环补能 · 香菱先 E 后 Q |
| 菲谢尔双魔导 | 27,140 | 30,553 | 12.58% | 短轴快切 · 缩短连段 |
| 火神融化 · 仅茜特菈莉零能量 | 75,897 | 85,105 | 12.13% | 循环补能 · 错峰 70 帧 |
| 奥黛塔星扩散 | 32,808 | 36,365 | 10.84% | 奥黛塔二段战技 · 调整顺序 |
| 神鹤万心 | 43,018 | 47,295 | 9.94% | 短轴快切 · 缩短连段 |
| 胡桃双水 | 41,329 | 45,360 | 9.75% | 循环补能 · 循环缩短 45 帧 |
| 杜林双形态 | 34,976 | 38,268 | 9.41% | 短轴快切 · 缩短连段 · 杜林白龙 |
| 纯岩直伤 | 27,534 | 29,493 | 7.11% | 循环补能 · 荒泷一斗等 Q |
| 兹白月结晶 | 118,108 | 124,871 | 5.73% | 兹白四段普攻 · 哥伦比娅先手 |
| 草行久超绽放 | 43,744 | 46,059 | 5.29% | 循环补能 · 循环缩短 30 帧 |
| 雷神绫人 · 三精通 | 32,325 | 33,646 | 4.09% | 循环补能 · 接球与祭礼 |
| 雷神绫人 · 常规 | 34,938 | 35,923 | 2.82% | 循环补能 · 接球与祭礼 |
| 菲林斯月感电 | 120,917 | 123,426 | 2.07% | 菲林斯二段战技 · 缩短连段 |
| 刻菲激化 | 41,886 | 42,569 | 1.63% | 短轴快切 · 纳西妲续 E |
| 雷神国家队 · 零能量 | 25,666 | 25,949 | 1.1% | 集中爆发 · 雷电将军等 Q |
| 丝柯克冻结 | 124,808 | 126,071 | 1.01% | 集中爆发 · 延长连段 |
| 万达国际 | 27,211 | 27,276 | 0.24% | 循环补能 · 循环缩短 45 帧 |
| 冰主星超导 | 44,896 | 44,896 | 0% | 持续输出 |
| 菈乌玛月绽放 | 86,514 | 86,193 | -0.37% | 哥伦比娅月绽放 · 纳西妲接球 |
| 那维莱特双水 | 77,844 | 76,932 | -1.17% | 短轴快切 · 那维莱特等 Q |

## 复核入选脚本

展开每组可查两份脚本共用的配装与敌人配置，以及各自动作。将共用配置放在任意一份动作脚本之前，即可交由 gcsim 模拟。各角色记录从左到右对应旧版和新版，依次列出个人平均 DPS、Q 和 E 的平均次数及反应触发次数。

<details><summary>火神融化</summary>

```text
  mavuika 77580 Q=3 E=3 melt=4.75 → mavuika 91418 Q=3 E=3 melt=13.87
  xilonen 493 Q=0 E=3 crystallize-pyro=3 → xilonen 495 Q=0 E=3 crystallize-pyro=3
  bennett 1639 Q=3 E=3  → bennett 1633 Q=3 E=3 
  citlali 4871 Q=2.29 E=3 melt=17.06 → citlali 6008 Q=2.96 E=5.44 melt=13.92
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,1.5 radius=0.75;

mavuika char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
mavuika add weapon="athousandblazingsuns" refine=1 lvl=90/90;
mavuika add set="obsidiancodex" count=4;
mavuika add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.396 atk=344 def=19 em=208 pyro%=0.466;

xilonen char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xilonen add weapon="favoniussword" refine=5 lvl=90/90;
xilonen add set="scrolloftheheroofcindercity" count=4;
xilonen add stats hp=4780 def%=1.654 er=0.718 def=175 cr=0.167 atk=344 em=80 heal=0.359;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

citlali char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
citlali add weapon="sacrificialfragments" refine=5 lvl=90/90;
citlali add set="scrolloftheheroofcindercity" count=4;
citlali add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;
```

旧版 · 循环补能

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .citlali.skill.ready { citlali skill; }
  if .citlali.burst.ready { citlali burst; }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

新版 · 循环补能 · 错峰 70 帧

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  let canReset = .citlali.skill.ready && .citlali.status.sacrificial-cd == 0;
  if .citlali.skill.ready { citlali skill; }
  if (.citlali.energy < .citlali.energymax || .citlali.burst.cd > 0) && .citlali.burst.cd <= 85 && .citlali.energy >= .citlali.energymax - 12 {
    if .citlali.onfield == 0 { citlali swap; }
    for let check = 0; check < 17; check = check + 1 {
      if .citlali.energy >= .citlali.energymax && .citlali.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .citlali.burst.ready { citlali burst; }
  if canReset && .citlali.status.sacrificial-cd > 0 {
    if .citlali.skill.ready { citlali skill; }
  }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      wait(70);
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

</details>

<details><summary>火神融化 · 固定玛薇卡</summary>

```text
  mavuika 77580 Q=3 E=3 melt=4.75 → mavuika 90998 Q=3 E=3 melt=13.83
  xilonen 493 Q=0 E=3 crystallize-pyro=3 → xilonen 499 Q=0 E=3 crystallize-pyro=3
  bennett 1639 Q=3 E=3  → bennett 1640 Q=3 E=3 
  citlali 4871 Q=2.29 E=3 melt=17.06 → citlali 6023 Q=2.95 E=5.45 melt=13.89
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,1.5 radius=0.75;

mavuika char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
mavuika add weapon="athousandblazingsuns" refine=1 lvl=90/90;
mavuika add set="obsidiancodex" count=4;
mavuika add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.396 atk=344 def=19 em=208 pyro%=0.466;

xilonen char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xilonen add weapon="favoniussword" refine=5 lvl=90/90;
xilonen add set="scrolloftheheroofcindercity" count=4;
xilonen add stats hp=4780 def%=1.654 er=0.718 def=175 cr=0.167 atk=344 em=80 heal=0.359;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

citlali char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
citlali add weapon="sacrificialfragments" refine=5 lvl=90/90;
citlali add set="scrolloftheheroofcindercity" count=4;
citlali add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;
```

旧版 · 循环补能

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .citlali.skill.ready { citlali skill; }
  if .citlali.burst.ready { citlali burst; }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

新版 · 循环补能 · 错峰 75 帧

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  let canReset = .citlali.skill.ready && .citlali.status.sacrificial-cd == 0;
  if .citlali.skill.ready { citlali skill; }
  if (.citlali.energy < .citlali.energymax || .citlali.burst.cd > 0) && .citlali.burst.cd <= 85 && .citlali.energy >= .citlali.energymax - 12 {
    if .citlali.onfield == 0 { citlali swap; }
    for let check = 0; check < 17; check = check + 1 {
      if .citlali.energy >= .citlali.energymax && .citlali.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .citlali.burst.ready { citlali burst; }
  if canReset && .citlali.status.sacrificial-cd > 0 {
    if .citlali.skill.ready { citlali skill; }
  }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      wait(75);
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

</details>

<details><summary>火神融化 · 零能量</summary>

```text
  mavuika 63760 Q=3 E=3 melt=2.96 → mavuika 73097 Q=3 E=3 melt=9.39
  xilonen 483 Q=0 E=3 crystallize-pyro=3 → xilonen 491 Q=0 E=3 crystallize-pyro=3
  bennett 1323 Q=2.21 E=3  → bennett 1331 Q=2.21 E=3 
  citlali 3589 Q=1.51 E=3 melt=16.61 → citlali 4662 Q=2.03 E=5.46 melt=16.65
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,1.5 radius=0.75;

mavuika char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
mavuika add weapon="athousandblazingsuns" refine=1 lvl=90/90;
mavuika add set="obsidiancodex" count=4;
mavuika add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.396 atk=344 def=19 em=208 pyro%=0.466;

xilonen char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
xilonen add weapon="favoniussword" refine=5 lvl=90/90;
xilonen add set="scrolloftheheroofcindercity" count=4;
xilonen add stats hp=4780 def%=1.654 er=0.718 def=175 cr=0.167 atk=344 em=80 heal=0.359;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

citlali char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
citlali add weapon="sacrificialfragments" refine=5 lvl=90/90;
citlali add set="scrolloftheheroofcindercity" count=4;
citlali add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;
```

旧版 · 循环补能

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .citlali.skill.ready { citlali skill; }
  if .citlali.burst.ready { citlali burst; }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

新版 · 循环补能 · 错峰 70 帧

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  let canReset = .citlali.skill.ready && .citlali.status.sacrificial-cd == 0;
  if .citlali.skill.ready { citlali skill; }
  if (.citlali.energy < .citlali.energymax || .citlali.burst.cd > 0) && .citlali.burst.cd <= 90 && .citlali.energy >= .citlali.energymax - 24 {
    if .citlali.onfield == 0 { citlali swap; }
    for let check = 0; check < 18; check = check + 1 {
      if .citlali.energy >= .citlali.energymax && .citlali.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .citlali.burst.ready { citlali burst; }
  if canReset && .citlali.status.sacrificial-cd > 0 {
    if .citlali.skill.ready { citlali skill; }
  }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      wait(70);
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

</details>

<details><summary>雷神国家队</summary>

```text
  raidenshogun 20246 Q=2.95 E=3 electrocharged=19.7 overload=5.6 → raidenshogun 21356 Q=2.91 E=3 electrocharged=25.98 overload=7.24
  xingqiu 5536 Q=2.9 E=5.66 electrocharged=26.06 vaporize=2.28 → xingqiu 4637 Q=2.91 E=5.71 electrocharged=20.51 vaporize=0.32
  bennett 2128 Q=2.97 E=5.01 overload=2.92 vaporize=3.5 → bennett 2113 Q=2.97 E=5.05 overload=2.97 vaporize=2.96
  xiangling 10383 Q=2.1 E=3 overload=10.97 vaporize=22.01 → xiangling 15058 Q=2.91 E=3 overload=19.54 vaporize=30.9
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

raidenshogun char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
raidenshogun add weapon="engulfinglightning" refine=1 lvl=90/90;
raidenshogun add set="emblemofseveredfate" count=4;
raidenshogun add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 electro%=0.466;

xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

xiangling char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xiangling add weapon="thecatch" refine=5 lvl=90/90;
xiangling add set="emblemofseveredfate" count=4;
xiangling add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=160 atk=344 def=19 atk%=0.519 pyro%=0.466;
```

旧版 · 循环补能

```text
active raidenshogun;
while 1 {
  let startFrame = f();
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; startFrame = startFrame + 90; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  xiangling attack;
  if .xiangling.burst.ready { xiangling burst; }
  if .xiangling.skill.ready { xiangling skill; }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  for let i = 0; i < 3; i = i + 1 {
    raidenshogun attack:3;
    if .raidenshogun.charge.ready { raidenshogun charge; }
  }
  raidenshogun attack;
  if .raidenshogun.charge.ready { raidenshogun charge; }
  if .bennett.skill.ready { bennett skill; xiangling attack:2; }
  while f() - startFrame < 1270 {
    raidenshogun attack;
  }
}
```

新版 · 循环补能 · 香菱先 E 后 Q

```text
active raidenshogun;
while 1 {
  let startFrame = f();
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; startFrame = startFrame + 90; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  xiangling attack;
  if .xiangling.skill.ready { xiangling skill; }
  if (.xiangling.energy < .xiangling.energymax || .xiangling.burst.cd > 0) && .xiangling.burst.cd <= 30 && .xiangling.energy >= .xiangling.energymax - 12 {
    if .xiangling.onfield == 0 { xiangling swap; }
    for let check = 0; check < 6; check = check + 1 {
      if .xiangling.energy >= .xiangling.energymax && .xiangling.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .xiangling.burst.ready { xiangling burst; }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  for let i = 0; i < 3; i = i + 1 {
    raidenshogun attack:3;
    if .raidenshogun.charge.ready { raidenshogun charge; }
  }
  raidenshogun attack;
  if .raidenshogun.charge.ready { raidenshogun charge; }
  if .bennett.skill.ready { bennett skill; xiangling attack:2; }
  while f() - startFrame < 1270 {
    raidenshogun attack;
  }
}
```

</details>

<details><summary>菲谢尔双魔导</summary>

```text
  fischl 11945 Q=1.39 E=2.38 electrocharged=20.49 overload=0.02 → fischl 13740 Q=1.94 E=2.54 electrocharged=27.43 overload=0.02
  sucrose 5541 Q=2.24 E=5.54 swirl-electro=18.71 swirl-hydro=15.93 swirl-pyro=0.33 → sucrose 5044 Q=2.73 E=5.64 swirl-electro=16.54 swirl-hydro=13.91 swirl-pyro=0.3
  xingqiu 6197 Q=2.89 E=5.88 electrocharged=15.11 vaporize=0.93 → xingqiu 6940 Q=2.99 E=5.89 electrocharged=18.88 vaporize=0.21
  bennett 3458 Q=3 E=7.35 overload=6.39 vaporize=7.46 → bennett 4829 Q=3.71 E=8.9 overload=9.31 vaporize=10.65
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

fischl char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
fischl add weapon="thestringless" refine=5 lvl=90/90;
fischl add set="goldentroupe" count=4;
fischl add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 electro%=0.466;

sucrose char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
sucrose add weapon="sacrificialfragments" refine=5 lvl=90/90;
sucrose add set="viridescentvenerer" count=4;
sucrose add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;
```

旧版 · 短轴快切

```text
active xingqiu;
while 1 {
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .sucrose.skill.ready { sucrose skill; }
  if .sucrose.burst.ready { sucrose burst; }
  sucrose attack:5;
  if .sucrose.skill.ready { sucrose skill; }
}
```

新版 · 短轴快切 · 缩短连段

```text
active xingqiu;
while 1 {
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .sucrose.skill.ready { sucrose skill; }
  if .sucrose.burst.ready { sucrose burst; }
  sucrose attack:3;
  if .sucrose.skill.ready { sucrose skill; }
}
```

</details>

<details><summary>火神融化 · 仅茜特菈莉零能量</summary>

```text
  mavuika 70208 Q=3 E=3 melt=3.08 → mavuika 78265 Q=3 E=3 melt=9.37
  xilonen 490 Q=0 E=3 crystallize-pyro=3 → xilonen 511 Q=0 E=3 crystallize-pyro=3
  bennett 1617 Q=3 E=3  → bennett 1612 Q=3 E=3 
  citlali 3582 Q=1.53 E=3 melt=15.46 → citlali 4716 Q=2 E=5.47 melt=16.78
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,1.5 radius=0.75;

mavuika char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
mavuika add weapon="athousandblazingsuns" refine=1 lvl=90/90;
mavuika add set="obsidiancodex" count=4;
mavuika add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.396 atk=344 def=19 em=208 pyro%=0.466;

xilonen char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xilonen add weapon="favoniussword" refine=5 lvl=90/90;
xilonen add set="scrolloftheheroofcindercity" count=4;
xilonen add stats hp=4780 def%=1.654 er=0.718 def=175 cr=0.167 atk=344 em=80 heal=0.359;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

citlali char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
citlali add weapon="sacrificialfragments" refine=5 lvl=90/90;
citlali add set="scrolloftheheroofcindercity" count=4;
citlali add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;
```

旧版 · 循环补能

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .citlali.skill.ready { citlali skill; }
  if .citlali.burst.ready { citlali burst; }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

新版 · 循环补能 · 错峰 70 帧

```text
active mavuika;
while 1 {
  let startFrame = f();
  if .mavuika.skill.ready { mavuika skill; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  let canReset = .citlali.skill.ready && .citlali.status.sacrificial-cd == 0;
  if .citlali.skill.ready { citlali skill; }
  if (.citlali.energy < .citlali.energymax || .citlali.burst.cd > 0) && .citlali.burst.cd <= 85 && .citlali.energy >= .citlali.energymax - 12 {
    if .citlali.onfield == 0 { citlali swap; }
    for let check = 0; check < 17; check = check + 1 {
      if .citlali.energy >= .citlali.energymax && .citlali.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .citlali.burst.ready { citlali burst; }
  if canReset && .citlali.status.sacrificial-cd > 0 {
    if .citlali.skill.ready { citlali skill; }
  }
  for let i = 0; i < 5; i = i + 1 {
    if .mavuika.burst.ready {
      mavuika burst;
      wait(70);
      mavuika charge:8, charge[final=1];
      break;
    }
    mavuika attack;
  }
  while f() - startFrame < 1200 {
    mavuika attack;
  }
}
```

</details>

<details><summary>奥黛塔星扩散</summary>

```text
  odette 15943 Q=4 E=8  → odette 18974 Q=4 E=8 
  kaedeharakazuha 9585 Q=4 E=7 stellar-swirl=34.11 → kaedeharakazuha 8393 Q=3.84 E=5.05 stellar-swirl=31.25
  sucrose 6790 Q=2.48 E=5.41 stellar-swirl=23.52 → sucrose 8521 Q=3 E=5.46 stellar-swirl=26.34
  layla 490 Q=0 E=4  → layla 477 Q=0 E=4.25 
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

odette char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
odette add weapon="favoniussword" refine=5 lvl=90/90;
odette add set="heartofthefurnace" count=4;
odette add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 cryo%=0.466;

kaedeharakazuha char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kaedeharakazuha add weapon="xiphosmoonlight" refine=5 lvl=90/90;
kaedeharakazuha add set="viridescentvenerer" count=4;
kaedeharakazuha add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

sucrose char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
sucrose add weapon="sacrificialfragments" refine=5 lvl=90/90;
sucrose add set="viridescentvenerer" count=4;
sucrose add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

layla char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
layla add weapon="thedockhandsassistant" refine=5 lvl=90/90;
layla add set="tenacityofthemillelith" count=4;
layla add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;
```

旧版 · 奥黛塔二段战技

```text
active layla;
while 1 {
  if .layla.skill.ready { layla skill; }
  if .odette.skill.ready { odette skill; }
  if .odette.burst.ready { odette burst; }
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .odette.status.odette-skill-recast > 45 {
    if .odette.status.odette-dance-double == 0 { odette attack; }
    if .odette.skill.ready { odette skill; }
  }
  if .sucrose.skill.ready { sucrose skill; }
  if .sucrose.burst.ready { sucrose burst; }
  sucrose attack:5;
  if .sucrose.skill.ready { sucrose skill; }
}
```

新版 · 奥黛塔二段战技 · 调整顺序

```text
active layla;
while 1 {
  if .layla.skill.ready { layla skill; }
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .odette.skill.ready { odette skill; }
  if .odette.burst.ready { odette burst; }
  if .odette.status.odette-skill-recast > 45 {
    if .odette.status.odette-dance-double == 0 { odette attack; }
    if .odette.skill.ready { odette skill; }
  }
  if .sucrose.skill.ready { sucrose skill; }
  if .sucrose.burst.ready { sucrose burst; }
  sucrose attack:5;
  if .sucrose.skill.ready { sucrose skill; }
}
```

</details>

<details><summary>神鹤万心</summary>

```text
  kamisatoayaka 32073 Q=2 E=4.95 freeze=0.93 → kamisatoayaka 34876 Q=2.09 E=5 
  shenhe 1949 Q=2.04 E=4 freeze=0.04 → shenhe 3321 Q=3 E=5 
  kaedeharakazuha 6863 Q=2.99 E=6 freeze=0.03 shatter=3.88 swirl-cryo=25.98 swirl-hydro=0.1 → kaedeharakazuha 6980 Q=3 E=6.22 shatter=1.62 swirl-cryo=29.99
  sangonomiyakokomi 2133 Q=0 E=3 freeze=16.12 → sangonomiyakokomi 2118 Q=0 E=3 freeze=16.42
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

kamisatoayaka char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kamisatoayaka add weapon="mistsplitterreforged" refine=1 lvl=90/90;
kamisatoayaka add set="blizzardstrayer" count=4;
kamisatoayaka add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.763 atk=344 def=19 em=61 cryo%=0.466;

shenhe char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
shenhe add weapon="calamityqueller" refine=1 lvl=90/90;
shenhe add set="noblesseoblige" count=4;
shenhe add stats hp=4780 atk%=1.276 er=1.178 atk=426 cr=0.299 def=19 em=101;

kaedeharakazuha char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kaedeharakazuha add weapon="xiphosmoonlight" refine=5 lvl=90/90;
kaedeharakazuha add set="viridescentvenerer" count=4;
kaedeharakazuha add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

sangonomiyakokomi char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
sangonomiyakokomi add weapon="prototypeamber" refine=5 lvl=90/90;
sangonomiyakokomi add set="oceanhuedclam" count=4;
sangonomiyakokomi add stats hp=6573 hp%=1.009 er=0.66 em=80 atk%=0.198 atk=344 def=19 hydro%=0.466 heal=0.359;
```

旧版 · 短轴快切

```text
active shenhe;
while 1 {
  if .shenhe.skill.ready { shenhe skill; }
  if .shenhe.burst.ready { shenhe burst; }
  if .sangonomiyakokomi.skill.ready { sangonomiyakokomi skill; }
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .kamisatoayaka.dash.ready { kamisatoayaka dash; }
  if .kamisatoayaka.skill.ready { kamisatoayaka skill; }
  if .kamisatoayaka.burst.ready { kamisatoayaka burst; }
  for let i = 0; i < 2; i = i + 1 {
    kamisatoayaka attack:3;
    if .kamisatoayaka.charge.ready { kamisatoayaka charge; }
  }
}
```

新版 · 短轴快切 · 缩短连段

```text
active shenhe;
while 1 {
  if .shenhe.skill.ready { shenhe skill; }
  if .shenhe.burst.ready { shenhe burst; }
  if .sangonomiyakokomi.skill.ready { sangonomiyakokomi skill; }
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .kamisatoayaka.dash.ready { kamisatoayaka dash; }
  if .kamisatoayaka.skill.ready { kamisatoayaka skill; }
  if .kamisatoayaka.burst.ready { kamisatoayaka burst; }
  for let i = 0; i < 1; i = i + 1 {
    kamisatoayaka attack:3;
    if .kamisatoayaka.charge.ready { kamisatoayaka charge; }
  }
}
```

</details>

<details><summary>胡桃双水</summary>

```text
  hutao 22970 Q=1.09 E=2.97 vaporize=33.67 → hutao 27399 Q=2 E=2.97 vaporize=37.34
  yelan 13181 Q=2.91 E=4 vaporize=1.11 → yelan 12945 Q=2.67 E=4.03 vaporize=1.06
  xingqiu 4687 Q=2.91 E=5.71  → xingqiu 4500 Q=2.93 E=3.92 vaporize=0.23
  zhongli 491 Q=0 E=3 crystallize-hydro=10.81 crystallize-pyro=0.06 → zhongli 516 Q=0 E=3 crystallize-hydro=10.36 crystallize-pyro=0.05
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

hutao char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
hutao add weapon="staffofhoma" refine=1 lvl=90/90;
hutao add set="crimsonwitchofflames" count=4;
hutao add stats hp=4780 cd=0.854 cr=0.641 er=0.33 hp%=0.396 atk=344 def=19 em=208 pyro%=0.466;

yelan char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
yelan add weapon="favoniuswarbow" refine=5 lvl=90/90;
yelan add set="emblemofseveredfate" count=4;
yelan add stats hp=4780 cd=0.854 cr=0.641 er=0.33 hp%=0.763 atk=344 def=19 em=61 hydro%=0.466;

xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

zhongli char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zhongli add weapon="blacktassel" refine=5 lvl=90/90;
zhongli add set="tenacityofthemillelith" count=4;
zhongli add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;
```

旧版 · 循环补能

```text
active zhongli;
while 1 {
  let startFrame = f();
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; startFrame = startFrame + 90; }
  if .yelan.skill.ready { yelan skill; }
  if .yelan.burst.ready { yelan burst; }
  if .hutao.skill.ready { hutao skill; }
  for let i = 0; i < 7; i = i + 1 {
    hutao attack:2;
    if .hutao.charge.ready { hutao charge; }
    hutao jump;
  }
  if .hutao.burst.ready { hutao burst; }
  if .yelan.skill.ready { yelan skill; }
  while f() - startFrame < 1270 {
    hutao attack;
  }
}
```

新版 · 循环补能 · 循环缩短 45 帧

```text
active zhongli;
while 1 {
  let startFrame = f();
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; startFrame = startFrame + 90; }
  if .yelan.skill.ready { yelan skill; }
  if .yelan.burst.ready { yelan burst; }
  if .hutao.skill.ready { hutao skill; }
  for let i = 0; i < 7; i = i + 1 {
    hutao attack:2;
    if .hutao.charge.ready { hutao charge; }
    hutao jump;
  }
  if .hutao.burst.ready { hutao burst; }
  if .yelan.skill.ready { yelan skill; }
  while f() - startFrame < 1225 {
    hutao attack;
  }
}
```

</details>

<details><summary>杜林双形态</summary>

```text
  durin 16689 Q=3 E=8 overload=11.51 vaporize=11.2 → durin 16310 Q=3 E=8 overload=17.04 vaporize=14.23
  fischl 10498 Q=2 E=2 electrocharged=16.24 overload=4.91 → fischl 12003 Q=2 E=2.12 electrocharged=15.14 overload=1
  xingqiu 4761 Q=3 E=5.87 electrocharged=14.02 vaporize=9.23 → xingqiu 5254 Q=3 E=5.87 electrocharged=17.96 vaporize=4.12
  bennett 3028 Q=3 E=8 overload=2.96 vaporize=6.71 → bennett 4701 Q=4 E=10 overload=7.91 vaporize=8.9
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

durin char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
durin add weapon="favoniussword" refine=5 lvl=90/90;
durin add set="adaycarvedfromrisingwinds" count=4;
durin add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=1.13 atk=344 def=19 em=101;

fischl char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
fischl add weapon="thestringless" refine=5 lvl=90/90;
fischl add set="goldentroupe" count=4;
fischl add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 electro%=0.466;

xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;
```

旧版 · 短轴快切 · 杜林白龙

```text
active xingqiu;
while 1 {
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .durin.skill.ready { durin skill, skill; }
  if .durin.burst.ready { durin burst; }
  durin attack:6;
}
```

新版 · 短轴快切 · 缩短连段 · 杜林白龙

```text
active xingqiu;
while 1 {
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .bennett.skill.ready { bennett skill; }
  if .bennett.burst.ready { bennett burst; }
  if .durin.skill.ready { durin skill, skill; }
  if .durin.burst.ready { durin burst; }
  durin attack:3;
}
```

</details>

<details><summary>纯岩直伤</summary>

```text
  aratakiitto 17218 Q=2.09 E=3  → aratakiitto 19228 Q=2.41 E=3 
  gorou 942 Q=2.03 E=3  → gorou 943 Q=2.02 E=3 
  albedo 8162 Q=0 E=3  → albedo 8120 Q=0 E=3 
  zhongli 1212 Q=0 E=3  → zhongli 1202 Q=0 E=3 
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

aratakiitto char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
aratakiitto add weapon="redhornstonethresher" refine=1 lvl=90/90;
aratakiitto add set="huskofopulentdreams" count=4;
aratakiitto add stats hp=4780 cd=0.854 cr=0.641 er=0.33 def%=0.955 atk=344 def=19 em=61 geo%=0.466;

gorou char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
gorou add weapon="favoniuswarbow" refine=5 lvl=90/90;
gorou add set="noblesseoblige" count=4;
gorou add stats hp=4780 cd=0.854 cr=0.641 er=0.848 def%=0.831 atk=344 def=19 em=101;

albedo char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
albedo add weapon="cinnabarspindle" refine=5 lvl=90/90;
albedo add set="goldentroupe" count=4;
albedo add stats hp=4780 cd=0.854 cr=0.641 er=0.33 def%=0.955 atk=344 def=19 em=61 geo%=0.466;

zhongli char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zhongli add weapon="blacktassel" refine=5 lvl=90/90;
zhongli add set="tenacityofthemillelith" count=4;
zhongli add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;
```

旧版 · 循环补能

```text
active zhongli;
while 1 {
  let startFrame = f();
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .albedo.skill.ready { albedo skill; }
  if .gorou.skill.ready { gorou skill; }
  if .gorou.burst.ready { gorou burst; }
  if .aratakiitto.burst.ready { aratakiitto burst; }
  if .aratakiitto.skill.ready { aratakiitto skill; }
  aratakiitto attack:13;
  while f() - startFrame < 1200 {
    aratakiitto attack;
  }
}
```

新版 · 循环补能 · 荒泷一斗等 Q

```text
active zhongli;
while 1 {
  let startFrame = f();
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .albedo.skill.ready { albedo skill; }
  if .gorou.skill.ready { gorou skill; }
  if .gorou.burst.ready { gorou burst; }
  if (.aratakiitto.energy < .aratakiitto.energymax || .aratakiitto.burst.cd > 0) && .aratakiitto.burst.cd <= 110 && .aratakiitto.energy >= .aratakiitto.energymax - 12 {
    if .aratakiitto.onfield == 0 { aratakiitto swap; }
    for let check = 0; check < 22; check = check + 1 {
      if .aratakiitto.energy >= .aratakiitto.energymax && .aratakiitto.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .aratakiitto.burst.ready { aratakiitto burst; }
  if .aratakiitto.skill.ready { aratakiitto skill; }
  aratakiitto attack:13;
  while f() - startFrame < 1200 {
    aratakiitto attack;
  }
}
```

</details>

<details><summary>兹白月结晶</summary>

```text
  zibai 76285 Q=2.61 E=14.13 lunarcrystallize=28.44 → zibai 82006 Q=2.18 E=14.91 lunarcrystallize=27.49
  linnea 24926 Q=2.99 E=3 lunarcrystallize=12.83 → linnea 26265 Q=2.69 E=3 lunarcrystallize=15.76
  columbina 14483 Q=3.01 E=3.17  → columbina 14703 Q=3 E=3.13 
  illuga 2414 Q=1.6 E=3 lunarcrystallize=4.19 → illuga 1897 Q=1.41 E=3.82 lunarcrystallize=2.42
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

zibai char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zibai add weapon="fluteofezpitzal" refine=5 lvl=90/90;
zibai add set="nightoftheskysunveiling" count=4;
zibai add stats hp=4780 cr=0.427 cd=1.282 er=0.33 def%=1.414 atk=344 def=19 em=101;

linnea char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
linnea add weapon="favoniuswarbow" refine=5 lvl=90/90;
linnea add set="aubadeofmorningstarandmoon" count=4;
linnea add stats hp=4780 cd=0.854 cr=0.641 er=0.33 def%=1.414 atk=344 def=19 em=101;

columbina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
columbina add weapon="prototypeamber" refine=5 lvl=90/90;
columbina add set="silkenmoonsserenade" count=4;
columbina add stats hp=4780 cd=0.854 cr=0.641 er=0.848 hp%=0.664 atk=344 def=19 em=101;

illuga char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
illuga add weapon="kitaincrossspear" refine=5 lvl=90/90;
illuga add set="silkenmoonsserenade" count=4;
illuga add stats hp=4780 em=512 er=1.178 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;
```

旧版 · 兹白四段普攻

```text
active columbina;
while 1 {
  if .columbina.skill.ready { columbina skill; }
  if .columbina.burst.ready { columbina burst; }
  if .illuga.skill.ready { illuga skill; }
  if .illuga.burst.ready { illuga burst; }
  if .linnea.skill.ready { linnea skill; }
  if .linnea.burst.ready { linnea burst; }
  if .zibai.skill.ready { zibai skill; }
  if .zibai.burst.ready { zibai burst; }
  while .zibai.status.zibai-skill > 60 {
    if .zibai.radiance >= 70 && .zibai.skill.ready { zibai skill; }
    if .zibai.status.zibai-skill > 60 { zibai attack:4; } else { break; }
  }
  zibai attack;
}
```

新版 · 兹白四段普攻 · 哥伦比娅先手

```text
active illuga;
while 1 {
  if .illuga.skill.ready { illuga skill; }
  if .illuga.burst.ready { illuga burst; }
  if .columbina.skill.ready { columbina skill; }
  if .columbina.burst.ready { columbina burst; }
  if .linnea.skill.ready { linnea skill; }
  if .linnea.burst.ready { linnea burst; }
  if .zibai.skill.ready { zibai skill; }
  if .zibai.burst.ready { zibai burst; }
  while .zibai.status.zibai-skill > 60 {
    if .zibai.radiance >= 70 && .zibai.skill.ready { zibai skill; }
    if .zibai.status.zibai-skill > 60 { zibai attack:4; } else { break; }
  }
  zibai attack;
}
```

</details>

<details><summary>草行久超绽放</summary>

```text
  nahida 6700 Q=2.18 E=5.12 bloom=17.15 quicken=3.03 spread=6.25 → nahida 7055 Q=2.12 E=6 bloom=16.84 quicken=3.21 spread=6.73
  xingqiu 3879 Q=2.94 E=5.76 bloom=29.3 → xingqiu 3759 Q=2.91 E=3.91 bloom=29.85 electrocharged=0.28
  kukishinobu 22638 Q=0 E=3 aggravate=0.08 electrocharged=2.89 hyperbloom=55.14 quicken=10.14 → kukishinobu 24082 Q=0 E=3 aggravate=1 electrocharged=2.65 hyperbloom=56.89 quicken=10.91
  yelan 10527 Q=2.96 E=3.09 bloom=17.99 electrocharged=0.05 → yelan 11163 Q=2.88 E=3.14 bloom=19.81 electrocharged=0.23
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

nahida char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
nahida add weapon="sacrificialfragments" refine=5 lvl=90/90;
nahida add set="deepwoodmemories" count=4;
nahida add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=454 atk=344 def=19 atk%=0.251;

xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

kukishinobu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kukishinobu add weapon="ironsting" refine=5 lvl=90/90;
kukishinobu add set="flowerofparadiselost" count=4;
kukishinobu add stats hp=4780 em=659 er=0.77 hp%=0.443 cr=0.167 atk=344 def=19 atk%=0.251;

yelan char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
yelan add weapon="favoniuswarbow" refine=5 lvl=90/90;
yelan add set="emblemofseveredfate" count=4;
yelan add stats hp=4780 cd=0.854 cr=0.641 er=0.33 hp%=0.763 atk=344 def=19 em=61 hydro%=0.466;
```

旧版 · 循环补能

```text
active nahida;
while 1 {
  let startFrame = f();
  if .nahida.skill.ready { nahida skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; startFrame = startFrame + 90; }
  if .yelan.skill.ready { yelan skill; }
  if .yelan.burst.ready { yelan burst; }
  if .kukishinobu.skill.ready { kukishinobu skill; }
  if .nahida.burst.ready { nahida burst; }
  nahida attack:9;
  if .nahida.skill.ready { nahida skill; }
  nahida attack:5;
  if .yelan.skill.ready { yelan skill; }
  while f() - startFrame < 1270 {
    nahida attack;
  }
}
```

新版 · 循环补能 · 循环缩短 30 帧

```text
active nahida;
while 1 {
  let startFrame = f();
  if .nahida.skill.ready { nahida skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; startFrame = startFrame + 90; }
  if .yelan.skill.ready { yelan skill; }
  if .yelan.burst.ready { yelan burst; }
  if .kukishinobu.skill.ready { kukishinobu skill; }
  if .nahida.burst.ready { nahida burst; }
  nahida attack:9;
  if .nahida.skill.ready { nahida skill; }
  nahida attack:5;
  if .yelan.skill.ready { yelan skill; }
  while f() - startFrame < 1240 {
    nahida attack;
  }
}
```

</details>

<details><summary>雷神绫人 · 三精通</summary>

```text
  raidenshogun 11648 Q=0 E=3 aggravate=11.33 electrocharged=3.38 hyperbloom=22.17 quicken=4.63 → raidenshogun 12175 Q=0 E=3 aggravate=11.9 electrocharged=2.7 hyperbloom=24.28 quicken=7.81
  nahida 6001 Q=2 E=3 bloom=7.14 quicken=13.51 spread=11.39 → nahida 7375 Q=2 E=5.68 bloom=4.46 quicken=12.32 spread=17.32
  zhongli 534 Q=0 E=3 crystallize-electro=2.09 crystallize-hydro=2.04 → zhongli 528 Q=0 E=3 crystallize-electro=1.22 crystallize-hydro=0.59
  kamisatoayato 14143 Q=1.98 E=3 bloom=15.16 electrocharged=3.39 → kamisatoayato 13568 Q=1.98 E=3 bloom=20.19 electrocharged=1.89
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

raidenshogun char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
raidenshogun add weapon="engulfinglightning" refine=1 lvl=90/90;
raidenshogun add set="emblemofseveredfate" count=4;
raidenshogun add stats hp=4780 cd=0.854 cr=0.33 er=0.33 atk%=0.297 atk=344 def=19 em=561;

nahida char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
nahida add weapon="sacrificialfragments" refine=5 lvl=90/90;
nahida add set="deepwoodmemories" count=4;
nahida add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=454 atk=344 def=19 atk%=0.251;

zhongli char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zhongli add weapon="blacktassel" refine=5 lvl=90/90;
zhongli add set="tenacityofthemillelith" count=4;
zhongli add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;

kamisatoayato char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kamisatoayato add weapon="harangeppakufutsu" refine=1 lvl=90/90;
kamisatoayato add set="heartofdepth" count=4;
kamisatoayato add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;
```

旧版 · 循环补能

```text
active zhongli;
while 1 {
  let startFrame = f();
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if .kamisatoayato.burst.ready { kamisatoayato burst; }
  if .kamisatoayato.skill.ready { kamisatoayato skill; }
  kamisatoayato attack:13;
  while f() - startFrame < 1200 {
    kamisatoayato attack;
  }
}
```

新版 · 循环补能 · 接球与祭礼

```text
active zhongli;
while 1 {
  let startFrame = f();
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .raidenshogun.skill.ready { raidenshogun skill; }
  let canReset = .nahida.skill.ready && .nahida.status.sacrificial-cd == 0;
  if .nahida.skill.ready { nahida skill; }
  if (.nahida.energy < .nahida.energymax || .nahida.burst.cd > 0) && .nahida.burst.cd <= 90 && .nahida.energy >= .nahida.energymax - 24 {
    if .nahida.onfield == 0 { nahida swap; }
    for let check = 0; check < 18; check = check + 1 {
      if .nahida.energy >= .nahida.energymax && .nahida.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .nahida.burst.ready { nahida burst; }
  if canReset && .nahida.status.sacrificial-cd > 0 {
    if .nahida.skill.ready { nahida skill; }
  }
  if .kamisatoayato.burst.ready { kamisatoayato burst; }
  if .kamisatoayato.skill.ready { kamisatoayato skill; }
  kamisatoayato attack:13;
  while f() - startFrame < 1200 {
    kamisatoayato attack;
  }
}
```

</details>

<details><summary>雷神绫人 · 常规</summary>

```text
  raidenshogun 23765 Q=2.85 E=3 aggravate=36.78 hyperbloom=12.01 quicken=6.71 → raidenshogun 23649 Q=2.93 E=3 aggravate=35.65 electrocharged=0 hyperbloom=12.47 quicken=7.05
  nahida 7919 Q=2.88 E=3 bloom=0.08 quicken=18.76 spread=18.96 → nahida 8895 Q=2.81 E=5.53 bloom=0.04 quicken=17.03 spread=23.19
  zhongli 511 Q=0 E=3 crystallize-electro=6.26 → zhongli 514 Q=0 E=3 crystallize-electro=6.28
  kamisatoayato 2743 Q=1.88 E=3 bloom=12.38 electrocharged=0.47 → kamisatoayato 2865 Q=1.94 E=3 bloom=12.91 electrocharged=0.46
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

raidenshogun char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
raidenshogun add weapon="engulfinglightning" refine=1 lvl=90/90;
raidenshogun add set="emblemofseveredfate" count=4;
raidenshogun add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 electro%=0.466;

nahida char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
nahida add weapon="sacrificialfragments" refine=5 lvl=90/90;
nahida add set="deepwoodmemories" count=4;
nahida add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=454 atk=344 def=19 atk%=0.251;

zhongli char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zhongli add weapon="blacktassel" refine=5 lvl=90/90;
zhongli add set="tenacityofthemillelith" count=4;
zhongli add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;

kamisatoayato char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kamisatoayato add weapon="harangeppakufutsu" refine=1 lvl=90/90;
kamisatoayato add set="heartofdepth" count=4;
kamisatoayato add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;
```

旧版 · 循环补能

```text
active raidenshogun;
while 1 {
  let startFrame = f();
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if .kamisatoayato.burst.ready { kamisatoayato burst; }
  if .kamisatoayato.skill.ready { kamisatoayato skill; }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  for let i = 0; i < 3; i = i + 1 {
    raidenshogun attack:3;
    if .raidenshogun.charge.ready { raidenshogun charge; }
  }
  raidenshogun attack;
  if .raidenshogun.charge.ready { raidenshogun charge; }
  while f() - startFrame < 1200 {
    raidenshogun attack;
  }
}
```

新版 · 循环补能 · 接球与祭礼

```text
active raidenshogun;
while 1 {
  let startFrame = f();
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  let canReset = .nahida.skill.ready && .nahida.status.sacrificial-cd == 0;
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if canReset && .nahida.status.sacrificial-cd > 0 {
    if .nahida.skill.ready { nahida skill; }
  }
  if .kamisatoayato.burst.ready { kamisatoayato burst; }
  if .kamisatoayato.skill.ready { kamisatoayato skill; }
  if (.raidenshogun.energy < .raidenshogun.energymax || .raidenshogun.burst.cd > 0) && .raidenshogun.burst.cd <= 90 && .raidenshogun.energy >= .raidenshogun.energymax - 24 {
    if .raidenshogun.onfield == 0 { raidenshogun swap; }
    for let check = 0; check < 18; check = check + 1 {
      if .raidenshogun.energy >= .raidenshogun.energymax && .raidenshogun.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  for let i = 0; i < 3; i = i + 1 {
    raidenshogun attack:3;
    if .raidenshogun.charge.ready { raidenshogun charge; }
  }
  raidenshogun attack;
  if .raidenshogun.charge.ready { raidenshogun charge; }
  while f() - startFrame < 1200 {
    raidenshogun attack;
  }
}
```

</details>

<details><summary>菲林斯月感电</summary>

```text
  flins 62620 Q=6.18 E=9.36 lunarcharged=27.18 → flins 64597 Q=6.22 E=9.52 lunarcharged=26.65
  ineffa 47729 Q=2 E=4 lunarcharged=34.39 → ineffa 49287 Q=2.02 E=4 lunarcharged=35.36
  aino 8896 Q=4 E=4 lunarcharged=22.78 → aino 7738 Q=3.98 E=4 lunarcharged=21.61
  sucrose 1672 Q=2 E=4.82 swirl-electro=9.46 swirl-hydro=1.63 → sucrose 1803 Q=2 E=4.77 swirl-electro=10.19 swirl-hydro=1.55
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

flins char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
flins add weapon="bloodsoakedruins" refine=1 lvl=90/90;
flins add set="nightoftheskysunveiling" count=4;
flins add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=1.13 atk=344 def=19 em=101;

ineffa char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
ineffa add weapon="fracturedhalo" refine=1 lvl=90/90;
ineffa add set="aubadeofmorningstarandmoon" count=4;
ineffa add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=1.13 atk=344 def=19 em=101;

aino char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
aino add weapon="favoniusgreatsword" refine=5 lvl=90/90;
aino add set="silkenmoonsserenade" count=4;
aino add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=248;

sucrose char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
sucrose add weapon="sacrificialfragments" refine=5 lvl=90/90;
sucrose add set="viridescentvenerer" count=4;
sucrose add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;
```

旧版 · 菲林斯二段战技

```text
active aino;
while 1 {
  if .aino.skill.ready { aino skill; }
  if .aino.burst.ready { aino burst; }
  if .ineffa.skill.ready { ineffa skill; }
  if .ineffa.burst.ready { ineffa burst; }
  if .sucrose.skill.ready { sucrose skill; }
  if .sucrose.burst.ready { sucrose burst; }
  if .flins.status.manifest-flame == 0 && .flins.skill.ready { flins skill; }
  while .flins.status.manifest-flame > 45 {
    if .flins.status.manifest-flame > 45 && .flins.skill.ready { flins skill; }
    if .flins.status.thunderous-symphony > 45 && .flins.burst.ready { flins burst; }
    flins attack;
  }
  flins attack:2;
}
```

新版 · 菲林斯二段战技 · 缩短连段

```text
active aino;
while 1 {
  if .aino.skill.ready { aino skill; }
  if .aino.burst.ready { aino burst; }
  if .ineffa.skill.ready { ineffa skill; }
  if .ineffa.burst.ready { ineffa burst; }
  if .sucrose.skill.ready { sucrose skill; }
  if .sucrose.burst.ready { sucrose burst; }
  if .flins.status.manifest-flame == 0 && .flins.skill.ready { flins skill; }
  while .flins.status.manifest-flame > 85 {
    if .flins.status.manifest-flame > 45 && .flins.skill.ready { flins skill; }
    if .flins.status.thunderous-symphony > 45 && .flins.burst.ready { flins burst; }
    flins attack;
  }
  flins attack:2;
}
```

</details>

<details><summary>刻菲激化</summary>

```text
  keqing 16774 Q=4 E=16 aggravate=47.99 quicken=0.39 → keqing 16982 Q=4 E=15.96 aggravate=48.21 quicken=0.77
  fischl 14821 Q=2 E=2 aggravate=50.23 quicken=8 → fischl 14946 Q=2 E=2.01 aggravate=50.63 quicken=6.02
  nahida 9742 Q=2.3 E=8 quicken=22.69 spread=27.69 → nahida 10104 Q=2.09 E=9.06 quicken=24.06 spread=29.24
  zhongli 549 Q=0 E=5 crystallize-electro=9.62 → zhongli 536 Q=0 E=4.31 crystallize-electro=9.28
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

keqing char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
keqing add weapon="lionsroar" refine=5 lvl=90/90;
keqing add set="thunderingfury" count=4;
keqing add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 electro%=0.466;

fischl char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
fischl add weapon="thestringless" refine=5 lvl=90/90;
fischl add set="goldentroupe" count=4;
fischl add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 electro%=0.466;

nahida char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
nahida add weapon="sacrificialfragments" refine=5 lvl=90/90;
nahida add set="deepwoodmemories" count=4;
nahida add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=454 atk=344 def=19 atk%=0.251;

zhongli char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
zhongli add weapon="blacktassel" refine=5 lvl=90/90;
zhongli add set="tenacityofthemillelith" count=4;
zhongli add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;
```

旧版 · 短轴快切

```text
active zhongli;
while 1 {
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .keqing.skill.ready { keqing skill, skill; }
  if .keqing.burst.ready { keqing burst; }
  for let i = 0; i < 2; i = i + 1 {
    keqing attack;
    if .keqing.charge.ready { keqing charge; }
  }
}
```

新版 · 短轴快切 · 纳西妲续 E

```text
active zhongli;
while 1 {
  if .zhongli.skill.ready { zhongli skill[hold=1]; }
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .keqing.skill.ready { keqing skill, skill; }
  if .keqing.burst.ready { keqing burst; }
  for let i = 0; i < 2; i = i + 1 {
    keqing attack;
    if .keqing.charge.ready { keqing charge; }
  }
  if .nahida.skill.ready { nahida skill; }
}
```

</details>

<details><summary>雷神国家队 · 零能量</summary>

```text
  raidenshogun 14783 Q=1.75 E=4.02 electrocharged=13.97 overload=3.61 → raidenshogun 14867 Q=1.84 E=4.12 electrocharged=14.02 overload=3.43
  xingqiu 2443 Q=1.02 E=3.96 electrocharged=15.47 vaporize=1.65 → xingqiu 2563 Q=1.04 E=4.16 electrocharged=16 vaporize=1.67
  bennett 1584 Q=2 E=5 overload=3.55 vaporize=2.79 → bennett 1571 Q=2 E=4.97 overload=3.43 vaporize=2.89
  xiangling 6856 Q=1 E=3.91 overload=12.34 vaporize=13.58 → xiangling 6948 Q=1.01 E=3.89 overload=12.28 vaporize=13.78
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

raidenshogun char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
raidenshogun add weapon="engulfinglightning" refine=1 lvl=90/90;
raidenshogun add set="emblemofseveredfate" count=4;
raidenshogun add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 electro%=0.466;

xingqiu char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
xingqiu add weapon="sacrificialsword" refine=5 lvl=90/90;
xingqiu add set="emblemofseveredfate" count=4;
xingqiu add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

xiangling char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100,start_energy=0];
xiangling add weapon="thecatch" refine=5 lvl=90/90;
xiangling add set="emblemofseveredfate" count=4;
xiangling add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=160 atk=344 def=19 atk%=0.519 pyro%=0.466;
```

旧版 · 集中爆发

```text
active raidenshogun;
while 1 {
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  if .xiangling.burst.ready { xiangling burst; }
  if .xiangling.skill.ready { xiangling skill; }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  for let i = 0; i < 3; i = i + 1 {
    raidenshogun attack:3;
    if .raidenshogun.charge.ready { raidenshogun charge; }
  }
  raidenshogun attack;
  if .raidenshogun.charge.ready { raidenshogun charge; }
}
```

新版 · 集中爆发 · 雷电将军等 Q

```text
active raidenshogun;
while 1 {
  if .raidenshogun.skill.ready { raidenshogun skill; }
  if .xingqiu.burst.ready { xingqiu burst; }
  let firstSkill = .xingqiu.skill.ready;
  if .xingqiu.skill.ready { xingqiu skill; }
  if .xingqiu.skill.ready && firstSkill && .xingqiu.status.sacrificial-cd > 0 { xingqiu skill; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  if .xiangling.burst.ready { xiangling burst; }
  if .xiangling.skill.ready { xiangling skill; }
  if (.raidenshogun.energy < .raidenshogun.energymax || .raidenshogun.burst.cd > 0) && .raidenshogun.burst.cd <= 20 && .raidenshogun.energy >= .raidenshogun.energymax - 12 {
    if .raidenshogun.onfield == 0 { raidenshogun swap; }
    for let check = 0; check < 4; check = check + 1 {
      if .raidenshogun.energy >= .raidenshogun.energymax && .raidenshogun.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .raidenshogun.burst.ready { raidenshogun burst; }
  for let i = 0; i < 3; i = i + 1 {
    raidenshogun attack:3;
    if .raidenshogun.charge.ready { raidenshogun charge; }
  }
  raidenshogun attack;
  if .raidenshogun.charge.ready { raidenshogun charge; }
}
```

</details>

<details><summary>丝柯克冻结</summary>

```text
  skirk 73857 Q=3 E=3 freeze=15.11 → skirk 76064 Q=3 E=3 freeze=13.56
  escoffier 20588 Q=2 E=3 freeze=16.03 → escoffier 20261 Q=2 E=3 freeze=15.7
  furina 16563 Q=2.68 E=3 freeze=10.14 → furina 15948 Q=2.09 E=3 freeze=10.93
  yelan 13801 Q=2.79 E=3 freeze=13.31 → yelan 13798 Q=2.92 E=3 freeze=14.13
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

skirk char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
skirk add weapon="azurelight" refine=1 lvl=90/90;
skirk add set="finaleofthedeepgalleries" count=4;
skirk add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.763 atk=344 def=19 em=61 cryo%=0.466;

escoffier char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
escoffier add weapon="symphonistofscents" refine=1 lvl=90/90;
escoffier add set="goldentroupe" count=4;
escoffier add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 cryo%=0.466;

furina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
furina add weapon="fleuvecendreferryman" refine=5 lvl=90/90;
furina add set="goldentroupe" count=4;
furina add stats hp=4780 cd=0.854 cr=0.641 er=0.33 hp%=1.13 atk=344 def=19 em=101;

yelan char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
yelan add weapon="favoniuswarbow" refine=5 lvl=90/90;
yelan add set="emblemofseveredfate" count=4;
yelan add stats hp=4780 cd=0.854 cr=0.641 er=0.33 hp%=0.763 atk=344 def=19 em=61 hydro%=0.466;
```

旧版 · 集中爆发

```text
active furina;
while 1 {
  if .furina.skill.ready { furina skill; }
  if .furina.burst.ready { furina burst; }
  if .yelan.skill.ready { yelan skill; }
  if .yelan.burst.ready { yelan burst; }
  if .escoffier.skill.ready { escoffier skill; }
  if .escoffier.burst.ready { escoffier burst; }
  if .skirk.status.seven-phase-flash == 0 && .skirk.burst.ready { skirk burst; }
  if .skirk.skill.ready { skirk skill; }
  if .skirk.status.seven-phase-flash > 60 && .skirk.burst.ready { skirk burst; }
  skirk attack;
  for let i = 0; i < 19; i = i + 1 {
    if .skirk.status.seven-phase-flash < 20 { break; }
    if .skirk.status.seven-phase-flash > 90 && .skirk.void_rifts > 0 && .skirk.serpents_subtlety <= 24 && .skirk.charge.ready { skirk charge; } else { skirk attack; }
  }
}
```

新版 · 集中爆发 · 延长连段

```text
active furina;
while 1 {
  if .furina.skill.ready { furina skill; }
  if .furina.burst.ready { furina burst; }
  if .yelan.skill.ready { yelan skill; }
  if .yelan.burst.ready { yelan burst; }
  if .escoffier.skill.ready { escoffier skill; }
  if .escoffier.burst.ready { escoffier burst; }
  if .skirk.status.seven-phase-flash == 0 && .skirk.burst.ready { skirk burst; }
  if .skirk.skill.ready { skirk skill; }
  if .skirk.status.seven-phase-flash > 60 && .skirk.burst.ready { skirk burst; }
  skirk attack;
  for let i = 0; i < 22; i = i + 1 {
    if .skirk.status.seven-phase-flash < 20 { break; }
    if .skirk.status.seven-phase-flash > 90 && .skirk.void_rifts > 0 && .skirk.serpents_subtlety <= 24 && .skirk.charge.ready { skirk charge; } else { skirk attack; }
  }
}
```

</details>

<details><summary>万达国际</summary>

```text
  tartaglia 14433 Q=2 E=2 vaporize=6 → tartaglia 14516 Q=2 E=2 vaporize=6
  kaedeharakazuha 2358 Q=2 E=3 swirl-hydro=4 swirl-pyro=9 vaporize=4 → kaedeharakazuha 2356 Q=2 E=3 swirl-hydro=4 swirl-pyro=9 vaporize=4
  bennett 1185 Q=2 E=4 vaporize=1 → bennett 1187 Q=2 E=4 vaporize=1
  xiangling 9235 Q=2 E=3 vaporize=14 → xiangling 9217 Q=2 E=3 vaporize=14
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

tartaglia char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
tartaglia add weapon="polarstar" refine=1 lvl=90/90;
tartaglia add set="nymphsdream" count=4;
tartaglia add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.763 atk=344 def=19 em=61 hydro%=0.466;

kaedeharakazuha char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kaedeharakazuha add weapon="xiphosmoonlight" refine=5 lvl=90/90;
kaedeharakazuha add set="viridescentvenerer" count=4;
kaedeharakazuha add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

bennett char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
bennett add weapon="skywardblade" refine=1 lvl=90/90;
bennett add set="noblesseoblige" count=4;
bennett add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 pyro%=0.466;

xiangling char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xiangling add weapon="thecatch" refine=5 lvl=90/90;
xiangling add set="emblemofseveredfate" count=4;
xiangling add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=160 atk=344 def=19 atk%=0.519 pyro%=0.466;
```

旧版 · 循环补能

```text
active kaedeharakazuha;
while 1 {
  let startFrame = f();
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  if .xiangling.burst.ready { xiangling burst; }
  if .xiangling.skill.ready { xiangling skill; }
  if .tartaglia.burst.ready { tartaglia burst; }
  if .tartaglia.skill.ready { tartaglia skill; }
  for let i = 0; i < 5; i = i + 1 {
    tartaglia attack:3;
    if .tartaglia.status.tartagliamelee > 60 && .tartaglia.charge.ready { tartaglia charge; }
  }
  if .bennett.skill.ready { bennett skill; xiangling attack:2; }
  while f() - startFrame < 1200 {
    tartaglia attack;
  }
}
```

新版 · 循环补能 · 循环缩短 45 帧

```text
active kaedeharakazuha;
while 1 {
  let startFrame = f();
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .bennett.burst.ready { bennett burst; }
  if .bennett.skill.ready { bennett skill; }
  if .xiangling.burst.ready { xiangling burst; }
  if .xiangling.skill.ready { xiangling skill; }
  if .tartaglia.burst.ready { tartaglia burst; }
  if .tartaglia.skill.ready { tartaglia skill; }
  for let i = 0; i < 5; i = i + 1 {
    tartaglia attack:3;
    if .tartaglia.status.tartagliamelee > 60 && .tartaglia.charge.ready { tartaglia charge; }
  }
  if .bennett.skill.ready { bennett skill; xiangling attack:2; }
  while f() - startFrame < 1155 {
    tartaglia attack;
  }
}
```

</details>

<details><summary>冰主星超导</summary>

```text
  aethercryo 968 Q=2.98 E=3 stellar-conduct=3 → aethercryo 968 Q=2.98 E=3 stellar-conduct=3
  yaemiko 24832 Q=0 E=12 stellar-conduct=1.2 → yaemiko 24832 Q=0 E=12 stellar-conduct=1.2
  fischl 6437 Q=2 E=2 stellar-conduct=0.23 → fischl 6437 Q=2 E=2 stellar-conduct=0.23
  wriothesley 12659 Q=2.08 E=3 stellar-conduct=28.48 → wriothesley 12659 Q=2.08 E=3 stellar-conduct=28.48
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

aethercryo char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
aethercryo add weapon="favoniussword" refine=5 lvl=90/90;
aethercryo add set="noblesseoblige" count=4;
aethercryo add stats hp=4780 cd=0.854 cr=0.641 er=0.848 atk%=0.297 atk=344 def=19 em=61 cryo%=0.466;

yaemiko char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
yaemiko add weapon="kagurasverity" refine=1 lvl=90/90;
yaemiko add set="goldentroupe" count=4;
yaemiko add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 electro%=0.466;

fischl char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
fischl add weapon="thestringless" refine=5 lvl=90/90;
fischl add set="goldentroupe" count=4;
fischl add stats hp=4780 cd=0.854 cr=0.641 er=0.33 atk%=0.763 atk=344 def=19 em=61 electro%=0.466;

wriothesley char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
wriothesley add weapon="cashflowsupervision" refine=1 lvl=90/90;
wriothesley add set="marechausseehunter" count=4;
wriothesley add stats hp=4780 cr=0.427 cd=1.282 er=0.33 atk%=0.763 atk=344 def=19 em=61 cryo%=0.466;
```

旧版 · 持续输出

```text
active yaemiko;
while 1 {
  for let i = 0; i < 3; i = i + 1 {
    if .yaemiko.skill.ready { yaemiko skill; }
  }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .aethercryo.skill.ready { aethercryo skill; }
  if .aethercryo.burst.ready { aethercryo burst; }
  if .wriothesley.skill.ready { wriothesley skill; }
  if .wriothesley.burst.ready { wriothesley burst; }
  wriothesley attack:18;
}
```

新版 · 持续输出

```text
active yaemiko;
while 1 {
  for let i = 0; i < 3; i = i + 1 {
    if .yaemiko.skill.ready { yaemiko skill; }
  }
  if .fischl.oz-duration < 45 {
    if .fischl.skill.ready { fischl skill; } else if .fischl.burst.ready { fischl burst; }
  }
  if .aethercryo.skill.ready { aethercryo skill; }
  if .aethercryo.burst.ready { aethercryo burst; }
  if .wriothesley.skill.ready { wriothesley skill; }
  if .wriothesley.burst.ready { wriothesley burst; }
  wriothesley attack:18;
}
```

</details>

<details><summary>菈乌玛月绽放</summary>

```text
  lauma 13964 Q=2.75 E=3 lunarbloom=7.25 → lauma 13395 Q=3 E=3 lunarbloom=7.46
  columbina 53494 Q=3 E=3 lunarbloom=31.24 → columbina 52361 Q=3 E=3 lunarbloom=30.19
  nahida 7885 Q=2 E=3 lunarbloom=3.51 → nahida 8400 Q=2.06 E=4.01 lunarbloom=3.81
  nilou 11170 Q=0 E=12 lunarbloom=16.75 → nilou 12036 Q=0 E=12 lunarbloom=17.93
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

lauma char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
lauma add weapon="etherlightspindlelute" refine=5 lvl=90/90;
lauma add set="deepwoodmemories" count=4;
lauma add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

columbina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
columbina add weapon="prototypeamber" refine=5 lvl=90/90;
columbina add set="silkenmoonsserenade" count=4;
columbina add stats hp=4780 cd=0.854 cr=0.641 er=0.848 hp%=0.664 atk=344 def=19 em=101;

nahida char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
nahida add weapon="sacrificialfragments" refine=5 lvl=90/90;
nahida add set="deepwoodmemories" count=4;
nahida add stats hp=4780 cd=0.854 cr=0.641 er=0.33 em=454 atk=344 def=19 atk%=0.251;

nilou char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
nilou add weapon="keyofkhajnisut" refine=1 lvl=90/90;
nilou add set="tenacityofthemillelith" count=2;
nilou add set="vourukashasglow" count=2;
nilou add stats hp=6812 hp%=1.643 er=0.77 cr=0.132 em=141 atk=344 def=19;
```

旧版 · 哥伦比娅月绽放

```text
active nilou;
while 1 {
  if .nilou.skill.ready { nilou skill:4; }
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if .lauma.burst.ready { lauma burst; }
  if .lauma.skill.ready {
    if .dew > 0 { lauma skill[hold=1]; } else { lauma skill; }
  }
  if .columbina.skill.ready { columbina skill; }
  if .columbina.burst.ready { columbina burst; }
  for let i = 0; i < 5; i = i + 1 {
    columbina attack:2;
    if .dew > 0 && .columbina.charge.ready { columbina charge; }
  }
}
```

新版 · 哥伦比娅月绽放 · 纳西妲接球

```text
active nilou;
while 1 {
  if .nilou.skill.ready { nilou skill:4; }
  if .nahida.skill.ready { nahida skill; }
  if .nahida.burst.ready { nahida burst; }
  if .lauma.burst.ready { lauma burst; }
  if .lauma.skill.ready {
    if .dew > 0 { lauma skill[hold=1]; } else { lauma skill; }
  }
  if .columbina.skill.ready { columbina skill; }
  if .columbina.burst.ready { columbina burst; }
  for let i = 0; i < 5; i = i + 1 {
    columbina attack:2;
    if .dew > 0 && .columbina.charge.ready { columbina charge; }
  }
  if .nahida.energy < .nahida.energymax && .nahida.skill.ready {
    if .nahida.skill.ready { nahida skill; }
    for let check = 0; check < 20; check = check + 1 {
      if .nahida.energy >= .nahida.energymax { break; }
      wait(5);
    }
  }
}
```

</details>

<details><summary>那维莱特双水</summary>

```text
  neuvillette 50117 Q=3 E=3.1  → neuvillette 49686 Q=2.68 E=3.17 
  furina 21147 Q=2.58 E=3  → furina 21009 Q=2.75 E=3 
  kaedeharakazuha 5294 Q=3 E=5 swirl-hydro=26.52 → kaedeharakazuha 5015 Q=2.91 E=4.75 swirl-hydro=25.31
  xilonen 1285 Q=0 E=5 crystallize-hydro=5 → xilonen 1221 Q=0 E=4.75 crystallize-hydro=4.75
```

共用配置

```text
options iteration=48 duration=60 workers=2 swap_delay=12;
target lvl=100 pyro=0.1 hydro=0.1 electro=0.1 cryo=0.1 dendro=0.1 anemo=0.1 geo=0.1 physical=0.1 freeze_resist=0 pos=0,0 radius=0.75;

neuvillette char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
neuvillette add weapon="tomeoftheeternalflow" refine=1 lvl=90/90;
neuvillette add set="marechausseehunter" count=4;
neuvillette add stats hp=4780 cr=0.427 cd=1.282 er=0.33 hp%=0.763 atk=344 def=19 em=61 hydro%=0.466;

furina char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
furina add weapon="fleuvecendreferryman" refine=5 lvl=90/90;
furina add set="goldentroupe" count=4;
furina add stats hp=4780 cd=0.854 cr=0.641 er=0.33 hp%=1.13 atk=344 def=19 em=101;

kaedeharakazuha char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
kaedeharakazuha add weapon="xiphosmoonlight" refine=5 lvl=90/90;
kaedeharakazuha add set="viridescentvenerer" count=4;
kaedeharakazuha add stats hp=4780 em=659 er=0.77 atk%=0.443 cr=0.167 atk=344 def=19 hp%=0.251;

xilonen char lvl=90/90 cons=0 talent=9,9,9 +params=[start_hp%=100];
xilonen add weapon="favoniussword" refine=5 lvl=90/90;
xilonen add set="scrolloftheheroofcindercity" count=4;
xilonen add stats hp=4780 def%=1.654 er=0.718 def=175 cr=0.167 atk=344 em=80 heal=0.359;
```

旧版 · 短轴快切

```text
active furina;
while 1 {
  if .furina.skill.ready { furina skill; }
  if .furina.burst.ready { furina burst; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .neuvillette.skill.ready { neuvillette skill; }
  if .neuvillette.burst.ready { neuvillette burst; }
  neuvillette charge;
  for let i = 0; i < 1; i = i + 1 {
    if .neuvillette.droplets >= 3 { neuvillette charge; }
  }
}
```

新版 · 短轴快切 · 那维莱特等 Q

```text
active furina;
while 1 {
  if .furina.skill.ready { furina skill; }
  if .furina.burst.ready { furina burst; }
  if .xilonen.skill.ready { xilonen skill, attack:2; }
  if .kaedeharakazuha.skill.ready { kaedeharakazuha skill, high_plunge; }
  if .kaedeharakazuha.burst.ready { kaedeharakazuha burst; }
  if .neuvillette.skill.ready { neuvillette skill; }
  if (.neuvillette.energy < .neuvillette.energymax || .neuvillette.burst.cd > 0) && .neuvillette.burst.cd <= 90 && .neuvillette.energy >= .neuvillette.energymax - 24 {
    if .neuvillette.onfield == 0 { neuvillette swap; }
    for let check = 0; check < 18; check = check + 1 {
      if .neuvillette.energy >= .neuvillette.energymax && .neuvillette.burst.cd == 0 { break; }
      wait(5);
    }
  }
  if .neuvillette.burst.ready { neuvillette burst; }
  neuvillette charge;
  for let i = 0; i < 1; i = i + 1 {
    if .neuvillette.droplets >= 3 { neuvillette charge; }
  }
}
```

</details>
