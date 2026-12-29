// Text the engine, planner and shared rules write in Chinese, translated for
// display. One phrase per line: zh | en | ko | ja. `{0}` stands for a number, a
// name or any other text, which is translated on its own. Official names come
// from data/i18n; a line here wins over them. Read by ui/src/lib/i18n/game.ts.

const labels = `
火|Pyro|불|炎
水|Hydro|물|水
冰|Cryo|얼음|氷
雷|Electro|번개|雷
草|Dendro|풀|草
风|Anemo|바람|風
岩|Geo|바위|岩
物理|Physical|물리|物理
无色|Clear|무속성|無色
其他|Other|기타|その他
命中|hits|타격|ヒット
级|Level|레벨|レベル
角色|Character|캐릭터|キャラ
未知角色|Unknown character|알 수 없는 캐릭터|不明なキャラ
队伍|Team|파티|チーム
技能|Talent|특성|天賦
武器|Weapon|무기|武器
圣遗物|Artifact|성유물|聖遺物
敌人|Enemy|적|敵
目标|Target|대상|目標
目标 {0}|Target {0}|대상 {0}|目標 {0}
角色 {0}|Character {0}|캐릭터 {0}|キャラ {0}
角色 ID {0}|Character ID {0}|캐릭터 ID {0}|キャラ ID {0}
全队|Full team|파티 전체|チーム全員
生命值|HP|HP|HP
生命上限|Max HP|HP 최대치|HP上限
攻击力|ATK|공격력|攻撃力
防御力|DEF|방어력|防御力
生命值 %|HP %|HP %|HP %
攻击力 %|ATK %|공격력 %|攻撃力 %
防御力 %|DEF %|방어력 %|防御力 %
基础攻击力|Base ATK|기초 공격력|基礎攻撃力
基础防御力|Base DEF|기초 방어력|基礎防御力
基础生命值|Base HP|기초 HP|基礎HP
元素精通|Elemental Mastery|원소 마스터리|元素熟知
元素充能效率|Energy Recharge|원소 충전 효율|元素チャージ効率
元素充能|Energy Recharge|원소 충전|元素チャージ
元素充能 %|Energy Recharge %|원소 충전 효율 %|元素チャージ効率 %
元素充能%|Energy Recharge%|원소 충전 효율%|元素チャージ効率%
暴击率|CRIT Rate|치명타 확률|会心率
暴击率 %|CRIT Rate %|치명타 확률 %|会心率 %
暴击伤害|CRIT DMG|치명타 피해|会心ダメージ
暴击伤害 %|CRIT DMG %|치명타 피해 %|会心ダメージ %
治疗加成|Healing Bonus|치유 보너스|与える治癒効果
治疗加成 %|Healing Bonus %|치유 보너스 %|与える治癒効果 %
攻击速度|ATK SPD|공격 속도|攻撃速度
攻速|ATK SPD|공격 속도|攻撃速度
物理伤害加成|Physical DMG Bonus|물리 피해 보너스|物理ダメージ
物伤 %|Physical DMG %|물리 피해 %|物理ダメージ %
{0}元素伤害加成|{0} DMG Bonus|{0} 원소 피해 보너스|{0}元素ダメージ
{0}伤加成|{0} DMG Bonus|{0} 피해 보너스|{0}ダメージ
{0}伤 %|{0} DMG %|{0} 피해 %|{0}ダメージ %
{0}伤杯|{0} DMG goblet|{0} 피해 성배|{0}ダメージ杯
火伤|Pyro DMG|불 피해|炎ダメージ
水伤|Hydro DMG|물 피해|水ダメージ
冰伤|Cryo DMG|얼음 피해|氷ダメージ
雷伤|Electro DMG|번개 피해|雷ダメージ
草伤|Dendro DMG|풀 피해|草ダメージ
风伤|Anemo DMG|바람 피해|風ダメージ
岩伤|Geo DMG|바위 피해|岩ダメージ
物伤|Physical DMG|물리 피해|物理ダメージ
物理伤|Physical DMG|물리 피해|物理ダメージ
其他伤|Other DMG|기타 피해|その他ダメージ
普通火伤|Pyro DMG|불 피해|炎ダメージ
普通水伤|Hydro DMG|물 피해|水ダメージ
普通冰伤|Cryo DMG|얼음 피해|氷ダメージ
普通雷伤|Electro DMG|번개 피해|雷ダメージ
普通草伤|Dendro DMG|풀 피해|草ダメージ
普通风伤|Anemo DMG|바람 피해|風ダメージ
普通岩伤|Geo DMG|바위 피해|岩ダメージ
普通物理伤|Physical DMG|물리 피해|物理ダメージ
普通其他伤|Other DMG|기타 피해|その他ダメージ
单手剑|Sword|한손검|片手剣
双手剑|Claymore|양손검|両手剣
长柄武器|Polearm|장병기|長柄武器
法器|Catalyst|법구|法器
弓|Bow|활|弓
生之花|Flower of Life|생명의 꽃|生の花
死之羽|Plume of Death|죽음의 깃털|死の羽
时之沙|Sands of Eon|시간의 모래|時の砂
空之杯|Goblet of Eonothem|공간의 성배|空の杯
理之冠|Circlet of Logos|이성의 왕관|理の冠
`

const abilities = `
普攻|Normal Attack|일반 공격|通常攻撃
普通攻击|Normal Attack|일반 공격|通常攻撃
重击|Charged Attack|강공격|重撃
下落|Plunge|낙하|落下
下落攻击|Plunging Attack|낙하 공격|落下攻撃
高空下落|High Plunge|고공 낙하|高空落下
低空下落|Low Plunge|저공 낙하|低空落下
高空下落攻击|High Plunge|고공 낙하 공격|高空落下攻撃
低空下落攻击|Low Plunge|저공 낙하 공격|低空落下攻撃
下坠期间冲击|Plunge Collision|낙하 중 충격|落下中の衝撃
战技|Skill|스킬|スキル
战技 E|Skill E|스킬 E|スキル E
元素战技|Elemental Skill|원소전투 스킬|元素スキル
长按战技|Hold Skill|홀드 스킬|長押しスキル
长按战技 E|Hold Skill E|홀드 스킬 E|長押しスキル E
特殊战技|Special Skill|특수 스킬|特殊スキル
爆发|Burst|폭발|爆発
爆发 Q|Burst Q|폭발 Q|爆発 Q
元素爆发|Elemental Burst|원소폭발|元素爆発
瞄准|Aim|조준|狙い
瞄准射击|Aimed Shot|조준 사격|狙い撃ち
蓄力瞄准射击|Charged Aimed Shot|차지 조준 사격|チャージ狙い撃ち
满蓄力瞄准射击|Fully-Charged Aimed Shot|풀차지 조준 사격|フルチャージ狙い撃ち
切人|Swap|교체|交代
冲刺|Dash|대시|ダッシュ
跳跃|Jump|점프|ジャンプ
移动|Walk|이동|移動
等待|Wait|대기|待機
点按|Press|짧은 터치|一回押し
长按|Hold|홀드|長押し
起手|Initial|시작|初撃
持续|Tick|지속|継続
终结|Final|마무리|最終段
协同攻击|Coordinated Attack|협동 공격|協同攻撃
强化|Enhanced|강화|強化
追击|Follow-Up|추격|追撃
追加伤害|Additional DMG|추가 피해|追加ダメージ
附加伤害|Additive DMG|추가 피해|加算ダメージ
范围|AoE|범위|範囲
启动|Activation|발동|起動
自身受伤|Self damage|자신 피해|自傷
左侧|Left|왼쪽|左
右侧|Right|오른쪽|右
旋转|Twirl|회전|回転
斩击|Slash|베기|斬撃
脉冲|Pulse|펄스|パルス
最终段|Final hit|마지막 단|最終段
突破天赋一|1st Ascension Passive|돌파 특성 1|突破天賦1
突破天赋二|4th Ascension Passive|돌파 특성 2|突破天賦2
固有天赋|Passive Talent|고유 특성|固有天賦
{0}阶突破天赋|Ascension {0} Passive|{0}차 돌파 특성|第{0}段階突破天賦
一命|C1|1돌파|1凸
二命|C2|2돌파|2凸
三命|C3|3돌파|3凸
四命|C4|4돌파|4凸
五命|C5|5돌파|5凸
六命|C6|6돌파|6凸
梦见月瑞希一命|Yumemizuki Mizuki C1|유메미즈키 미즈키 1돌파|夢見月瑞希 1凸
{0} 命|C{0}|{0}돌파|{0}凸
{0}命|C{0}|{0}돌파|{0}凸
命座|Constellation|별자리|命ノ星座
{0} 阶|Level {0}|{0}단계|{0}段階
{0} 阶冰伤|Level {0} Cryo|{0}단계 얼음|{0}段階 氷
{0} 阶物伤|Level {0} Physical|{0}단계 물리|{0}段階 物理
{0} 阶翔风剑|Windborne Sword Lv. {0}|바람검 {0}단계|翔風の剣 {0}段階
灵剑终结|Spirit Blade Final|영검 마무리|霊剣 最終段
{0} 次步天梯|{0} Leaps|{0}회 도약|{0}回ジャンプ
{0} 层浪势|{0} Wave Momentum|파도 {0}스택|波勢{0}層
{0} 枚琢光镜|{0} Mirrors|거울 {0}개|鏡{0}枚
未分类伤害|Uncategorized DMG|미분류 피해|未分類ダメージ
圣遗物效果|Artifact effect|성유물 효과|聖遺物効果
武器效果|Weapon effect|무기 효과|武器効果
泡影破裂|Bubble burst|포영 파열|泡影破裂
夜魂攻击|Nightsoul attack|밤혼 공격|夜魂攻撃
强化普攻|Enhanced Normal Attack|강화 일반 공격|強化通常攻撃
强化重击|Enhanced Charged Attack|강화 강공격|強化重撃
聚能光束|Focused beam|집속 광선|集束ビーム
迴猎贯鳞炮|Scalepiercer Cannon|스케일피어서 캐논|回猟貫鱗砲
技能待确认|Unidentified talent|확인되지 않은 특성|未確認の天賦
冻结解除|Freeze Broken|빙결 해제|凍結解除
天衡之仪|Raiment: Just Scales|공정한 저울|天衡の儀
臼炮直射|Mortar Direct Fire|박격포 직사|臼砲直射
抵近轰击|Point-Blank Bombardment|근접 포격|近接砲撃
月转时隙|Lunar Phase Shift|월전시극|月転時隙
踏云献瑞|Charmed Cloudstrider|구름을 밟는 상서|踏雲献瑞
左一文字斩|Saichimonji Slash|왼쪽 일문자 베기|左一文字斬り
荒泷逆袈裟|Arataki Kesagiri|아라타키 역가사|荒瀧逆袈裟
连斩|Combo Slash|연속 베기|連斬
袖|Tamoto|소매|袖
袂|Tamoto|소매|袂
岩造物追加|Geo Construct bonus hit|바위 창조물 추가타|岩創造物の追撃
海薇玛夫人|Surintendante Chevalmarin|해마 부인|海薇瑪夫人
乌瑟勋爵|Gentilhomme Usher|어셔 경|ジェントルマン・アッシャー
谢贝蕾妲小姐|Mademoiselle Crabaletta|크라바레타 양|クラバレッタさん
翦月环|Feathermoon Ring|깃달 고리|翦月環
焕光追影弹|Shining Shadowhunt Shell|빛나는 그림자 추적탄|煥光の追影弾
溢光索魂弹|Radiant Soulseeker Shell|눈부신 영혼 수확탄|溢光の索魂弾
奥兹|Oz|오즈|オズ
战技召唤|Skill summon|스킬 소환|スキル召喚
爆发召唤|Burst summon|폭발 소환|爆発召喚
普通射击|Normal shot|일반 사격|通常射撃
贯穿射击|Piercing shot|관통 사격|貫通射撃
流涌之刃|Surging Blade|용솟는 칼날|湧流の刃
灵息之刺|Spiritbreath Thorn|영기의 가시|霊息の刺
驰轮车普攻|Flamestrider Normal Attack|바이크 일반 공격|バイク通常攻撃
驰轮车重击|Flamestrider Charged Attack|바이크 강공격|バイク重撃
狼魂|The Wolf Within|늑대의 혼|狼の魂
狂飙突进|Sturm und Drang|질풍노도|シュトゥルム・ウント・ドラング
刃轮巡猎|Blade Roller|칼날 바퀴 순렵|刃輪巡猟
环绕射击|Loop Shot|선회 사격|周回射撃
古华剑|Guhua Sword|고화검|古華剣
画雨笼山|Fatal Rainscreen|빗속의 산수화|画雨籠山
焰硝矢|Kindling Arrow|염초 화살|焔硝の矢
飓风箭|Hurricane Arrow|허리케인 화살|ハリケーンアロー
飓烈箭|Hurricane Arrow|허리케인 화살|ハリケーンアロー
苍星圣敕|Sacred Decree|창성의 칙령|蒼星の聖勅
裁灭|Doom|심판|裁滅
裁灭 {0}|Doom {0}|심판 {0}|裁滅 {0}
额外裁灭|Extra Doom|추가 심판|追加裁滅
额外裁灭 {0}|Extra Doom {0}|추가 심판 {0}|追加裁滅 {0}
光幕攻击|Projection Attack|광막 공격|光幕攻撃
剑舞步|Sword Dance|검무 스텝|剣舞のステップ
旋舞步|Whirling Steps|회전 스텝|旋舞のステップ
闲云冲击波|Driftcloud Wave|한운 충격파|閑雲の衝撃波
炽焰箭|Kindling|불꽃 화살|熾焔の矢
星璇|Charge Gem|별보석|星璇
风旋|Wind Vortex|바람 소용돌이|風の渦
风旋引爆|Vortex detonation|소용돌이 폭발|風渦の起爆
凯旋|Triumph|개선|凱旋
荡除之志|Will to Purge|소탕의 의지|掃討の意思
护持之志|Will to Protect|호위의 의지|護衛の意思
护持之志（切入自动开盾）|Will to Protect (auto shield on entry)|호위의 의지 (교체 시 자동 보호막)|護衛の意思（登場時に自動シールド）
护持之志（E开盾）|Will to Protect (E shield)|호위의 의지 (E 보호막)|護衛の意思（Eシールド）
终结劈|Finishing chop|마무리 내려치기|終結の振り下ろし
裁灭 · 第 {0} 位|Doom · Slot {0}|심판 · {0}번|裁滅 · {0}番
E 命中|Skill hit|스킬 적중|スキル命中
长 E 命中|Hold Skill hit|홀드 스킬 적중|長押しスキル命中
Q 命中|Burst hit|폭발 적중|爆発命中
战技命中|Skill hit|스킬 적중|スキル命中
长按战技命中|Hold Skill hit|홀드 스킬 적중|長押しスキル命中
爆发命中|Burst hit|폭발 적중|爆発命中
长E|Hold E|홀드E|長E
特E|Alt E|특E|特E
重|CA|강공|重
瞄|Aim|조준|狙
切|Swap|교체|交代
冲|Dash|대시|ダ
跳|Jump|점프|跳
移|Walk|이동|移
等|Wait|대기|待
劈|Chop|내려치기|斬
自动盾|Auto shield|자동 보호막|自動盾
E开盾|E shield|E 보호막|E盾
裁{0}|Doom{0}|심판{0}|裁{0}
续{0}|{0}|{0}|{0}
`

/** Hits the game does not name in its own talent text. */
const hits = `
第 {0} 段|Hit {0}|{0}단|{0}段目
一段|Stage 1|1단|1段
二段|Stage 2|2단|2段
长按一段|Hold Stage 1|홀드 1단|長押し1段
长按二段|Hold Stage 2|홀드 2단|長押し2段
一段蓄力|Charge Level 1|1단 차지|1段チャージ
二段蓄力|Charge Level 2|2단 차지|2段チャージ
蓄力|Charged|차지|チャージ
二命额外水弹|C2 Extra Water Ball|2돌파 추가 물폭탄|2凸 追加水弾
六命冰锥|C6 Icicle|6돌파 고드름|6凸 氷柱
突破天赋|Ascension Passive|돌파 특성|突破天賦
天赋爆裂|Passive Explosion|특성 폭발|天賦爆裂
手动引爆|Manual Detonation|수동 폭발|手動起爆
锁定属性|Stat Snapshot|스탯 고정|ステータス固定
治疗|Heal|치유|回復
尖刺|Spike|가시|棘
切斩|Cleave|베기|斬撃
切割|Cutting|절단|切断
水珠|Droplet|물방울|水玉
歌声之环|Melody Loop|노랫소리 고리|歌声の輪
冰点构图法|Freezing Point Composition|빙점 구도법|氷点構図法
超量装药|Overcharged|과충전|過充填
上挑攻击|Upward Sweep|올려치기|斬り上げ
无生命之契|0% Bond of Life|생명의 계약 없음|命の契約なし
生命之契至少100%|100%+ Bond of Life|생명의 계약 100% 이상|命の契約100%以上
生命之契低于100%|Under 100% Bond of Life|생명의 계약 100% 미만|命の契約100%未満
跃动|Leap|도약|跳躍
减伤|Mitigation|피해 감소|ダメージ軽減
爆裂|Explosion|폭발|爆裂
爆炸|Explosion|폭발|爆発
破裂|Break|파열|破裂
施加|Applied|부여|付与
领域持续|Field Tick|영역 지속|フィールド継続
额外攻击|Extra Attack|추가 공격|追加攻撃
连接|Connector|연결|接続
三阶|Level 3|3단계|3段階
召唤|Summon|소환|召喚
中间段月感电|Mid Lunar-Charged|중간 달 감전|中段 月感電
最终段月感电|Final Lunar-Charged|마지막 달 감전|最終段 月感電
额外月感电|Extra Lunar-Charged|추가 달 감전|追加月感電
霜寒|Frost|서리|霜寒
生命消耗|HP Drain|HP 소모|HP消費
荒性泡沫|Ousia Bubble|우시아 거품|ウーシアの泡
低生命|Low HP|낮은 HP|低HP
装满|Filled|가득 참|満タン
未装满|Unfilled|덜 참|未満タン
出入|In/Out|출입|出入り
自身扩散|Self Swirl|자가 확산|自己拡散
附加元素|Absorbed Element|추가 원소|付加元素
最后一击|Last Attack|마지막 일격|最後の一撃
额外斩击|Extra Slash|추가 베기|追加斬撃
弹跳|Bounce|튕김|バウンド
检测|Detect|감지|検知
放电|Discharge|방전|放電
循环|Cyclic|순환|循環
驰轮车|Flamestrider|바이크|バイク
业障除|Karmic Oblivion|업장제|業障除
协同|Unity|협동|協同
璇玑屏宝石|Jade Screen Gems|선기 병풍 보석|璇璣屏の宝石
弹射|Ricochet|도탄|跳弾
下坠冲击|Plunge Collision|낙하 충격|落下衝撃
满层|Max Stacks|최대 스택|最大層
远程|Ranged|원거리|遠距離
近战|Melee|근접|近接
闪|Flash|섬|閃
破|Burst|파|破
低空|Low|저공|低空
额外风元素攻击|Extra Anemo Attack|추가 바람 공격|追加風元素攻撃
显明|Luster|선명|顕明
贴身挂水|Hydro Application|근접 물 부착|近接水付着
创造|Creation|창조|創造
共鸣|Resonance|공명|共鳴
额外凯旋|Extra Triumph|추가 개선|追加凱旋
转位|Transpose|전위|転位
转位灵剑|Transpose Spirit Blade|전위 영검|転位霊剣
初始切割|Initial Cutting|초기 절단|初期切断
最大切割|Max Cutting|최대 절단|最大切断
初始切割附加元素|Initial Cutting Absorbed|초기 절단 추가 원소|初期切断 付加元素
最大切割附加元素|Max Cutting Absorbed|최대 절단 추가 원소|最大切断 付加元素
初始爆风|Initial Storm|초기 폭풍|初期爆風
最大爆风|Max Storm|최대 폭풍|最大爆風
初始爆风附加元素|Initial Storm Absorbed|초기 폭풍 추가 원소|初期爆風 付加元素
最大爆风附加元素|Max Storm Absorbed|최대 폭풍 추가 원소|最大爆風 付加元素
激烈爆发|Intense Explosion|격렬한 폭발|激しい爆発
持续攻击|Continuous Attack|지속 공격|継続攻撃
稳态炉心|Steady-State Core|안정 상태 융합로|安定コア
消耗递变信标|Beacon Consumed|신호기 소모|ビーコン消費
生灭之花|Fatal Blossom|생멸의 꽃|生滅の花
刹那之花|Transient Blossom|찰나의 꽃|刹那の花
冰尘弹|Freeze Bomb|얼음 먼지탄|氷塵弾
冷冻炸弹|Chillwater Bomblet|냉동 폭탄|冷凍爆弾
灵气脉|Spiritvein|영기맥|霊気脈
闪雷|Stormbreaker Bounce|섬뢰|閃雷
水波冲击|Wave Impact|물결 충격|水波衝撃
留影机|Kamera|사진기|写真機
瞬时剪影|Snappy Silhouette|순간 실루엣|瞬間シルエット
聚焦印象|Focused Impression|초점 인상|フォーカス印象
流焰追影弹射击|Burning Shadowhunt Shot|불꽃 그림자 추적탄 사격|流焔の追影弾 射撃
流焰追影弹|Burning Shadowhunt Shell|불꽃 그림자 추적탄|流焔の追影弾
裂风索魂弹|Galesplitting Soulseeker Shell|바람 가르는 영혼 수확탄|裂風の索魂弾
爆轰榴弹|Explosive Grenade|폭발 유탄|爆轟榴弾
二重毁伤弹|Secondary Explosive Shell|이중 파괴탄|二重毀傷弾
绢|Kinu|키누|絹
冰风暴|Ice Storm|얼음 폭풍|氷の嵐
霜陨风暴|Frostfall Storm|서리 폭풍|霜隕の嵐
黑曜星魔|Obsidian Tzitzimitl|흑요 별마|黒曜の星魔
渡荒之雷|Duststalker Bolt|황야의 번개|渡荒の雷
炽鬃拳|Flame-Mane's Fist|불갈기 주먹|熾鬣拳
焚落踢|Incineration Drive|소각 발차기|焚落蹴
赤鬃之血|Redmane's Blood|붉은 갈기의 피|赤鬣の血
猫爪|Icy Paw|고양이 발|ネコの手
售后服务弹|After-Sales Service Round|애프터서비스탄|アフターサービス弾
冻霜芭菲|Frosty Parfait|서리 파르페|凍霜パフェ
残缺的光降之剑|Broken Lightfall Sword|불완전한 광강의 검|不完全な光臨の剣
光降之剑|Lightfall Sword|광강의 검|光臨の剣
冰涡之剑|Icewhirl Brand|얼음 소용돌이 검|氷渦の剣
霜华矢|Frostflake Arrow|서리꽃 화살|霜華の矢
霜华绽发|Frostflake Arrow Bloom|서리꽃 만발|霜華満開
岩晶崩破|Crystal Collapse|암정 붕괴|岩晶崩壊
雷霆飞缒|Thunderbolt Rush|우레 돌진|雷霆飛鎚
秘药弹|Tonic Shot|비약탄|秘薬弾
薇尔琪塔|Birgitta|비르기타|ビルギッタ
薇尔琪塔放电|Birgitta Discharge|비르기타 방전|ビルギッタの放電
猫猫球|Meowball|냥냥볼|ニャンニャンボール
雷暴连斩|Thunderclap Slash|뇌폭 연참|雷暴連斬
龙息|Dragon Breath|용의 숨결|ドラゴンブレス
猫草豆蔻爆炸|Cat Grass Cardamom Explosion|캣그라스 카다멈 폭발|猫草カルダモン爆発
甩尾飞踢|Tail-Flicking Flying Kick|꼬리 휘두르기 킥|尻尾振り飛び蹴り
翻正爪击|Flipclaw Strike|뒤집기 발톱|宙返り爪撃
猫箱急件|Urgent Neko Parcel|고양이 급송 상자|猫箱急便
诡雷|Jumpy Dumpty Mine|부비트랩|地雷
砰砰重击|Boom-Boom Strike|쾅쾅 강공격|ドッカン重撃
星光弹|Starlight Slug|별빛탄|星光弾
飞星|Shooting Star|유성|飛星
露米百万吨重锤|Lumi Million Ton Crush|루미 백만 톤 망치|ルミの百万トンハンマー
露米加力重锤|Lumi Heavy Overdrive Hammer|루미 강력 망치|ルミの強化ハンマー
彩练术弹|Vivid Shot|채련 술탄|彩練術弾
谜影突刺|Enigmatic Feint|수수께끼 찌르기|謎影刺突
隐具余数|Prop Surplus|소품 잉여|隠し道具の余り
引爆礼花|Explosive Firework|폭죽 폭발|花火起爆
驰轮车冲刺|Flamestrider Sprint|바이크 대시|バイクダッシュ
驰轮车坠地冲击|Flamestrider Plunge|바이크 낙하 충격|バイク落下衝撃
焚曜之环|Rings of Searing Radiance|작열하는 빛의 고리|焚曜の輪
霜流矢|Flowfrost Arrow|서리 화살|霜流の矢
冰星信标|Rimestar Flare|얼음별 신호탄|氷星ビーコン
冰星破片|Rimestar Shard|얼음별 파편|氷星の破片
巨浪鲨鲨撕咬|Sharky's Surging Bite|상어의 거대 파도 물기|サメサメ大波噛みつき
鲨鲨飞弹|Shark Missile|상어 미사일|サメサメミサイル
踏鲨冲撞|Surfing Hit|상어 서핑 충돌|サメ乗り突進
灭净三业|Tri-Karma Purification|삼업의 정화|滅浄三業
支援炮击|Cannon Fire Support|지원 포격|支援砲撃
玫瑰晶弹|Rosula Shardshot|장미 수정탄|ローズ晶弾
水瀑|Waterfall|폭포|水瀑
衡平推裁|Equitable Judgment|형평의 심판|衡平な推裁
奥迹造影|Arcane Projection|오의 투영|奥跡の投影
永世流沔|Lingering Aeon|영원한 흐름|永世の流れ
水月|Luminous Illusion|수월|水月
水轮|Water Wheel|수륜|水輪
破晓终奏|Coda at Dawn's Tolling|새벽의 종곡|暁の終奏
拂羽舞步|Plume Dance Move|깃털 스텝|払羽の舞
旋翼舞步|Wing Dance Move|날개 스텝|旋翼の舞
显象超感|Hypersense|초감각|顕象超感
秘仪|Ritual|비의|秘儀
音波碰撞|Soundwave Collision|음파 충돌|音波衝突
诱巫饵铃|Witchlure Bell|마녀 유인 방울|魔女寄せの鈴
梦想一刀|Musou no Hitotachi|무상의 일태도|無想の一太刀
恶曜开眼|Baleful Omen: Eye|악요개안|悪曜開眼
雷狼攻击|Wolf Within|번개 늑대 공격|雷狼の攻撃
冰枪持续|Ice Lance Tick|얼음창 지속|氷槍 継続
轰炸|Bombardment|폭격|爆撃
负温聚能光束|Convective Inhibition Ray|영하 집속 광선|負温集束ビーム
扫射|Sweeping Fire|소사|掃射
冷凝射线|Condensed Beam|응결 광선|冷凝光線
棱晶弹|Prism Shot|프리즘탄|プリズム弾
聚风真眼|Windmuster Iris|바람의 진안|聚風真眼
小小关心气泡|Mini-Stration Bubble|작은 관심 방울|小さな思いやりの泡
炽火崩破|Fiery Collapse|불꽃 붕괴|熾火崩壊
藏蕴花矢|Clusterbloom Arrow|꽃무리 화살|蔵蘊の花矢
缠藤箭|Tanglevine Shaft|덩굴 화살|纏藤の矢
次级缠藤箭|Secondary Tanglevine Shaft|보조 덩굴 화살|次級纏藤の矢
大火山崩落|Volcano Kablam|대화산 붕괴|大火山崩落
飞踢|Flying Kick|날아차기|飛び蹴り
突进|Rush|돌진|突進
锅巴喷火|Guoba Flames|누룽지 화염|グゥオパァーの炎
天狐霆雷|Tenko Thunderbolt|천호의 뇌정|天狐の雷霆
大萝卜|Mega Radish|왕무|大ダイコン
破局矢|Breakthrough Barb|파국의 화살|破局の矢
梦念冲击波|Munen Shockwave|몽념 충격파|夢念の衝撃波
风翎|Wind Pinion|바람 깃|風の羽根
海染泡沫|Sea-Dyed Foam|바다색 거품|海染の泡
威光落雷|Falling Thunder|위광의 낙뢰|威光の落雷
岩芯破碎|Rockcore Meltdown|암심 파쇄|岩芯破砕
喷发激流|Torrent Surge|분출 격류|噴出激流
充盈|Suffusion|충만|充盈
冷静一下鸭|Cool Your Jets Ducky|진정하라 오리|落ち着いて、アヒルさん
水弹|Water Ball|물폭탄|水弾
厄月血火|Balemoon Bloodfire|액월의 혈화|厄月の血火
殉爆|Induced Explosion|유폭|誘爆
冰之刃|Ice Blade|얼음 칼날|氷の刃
夜巡之影|Nightwatch Shade|야간 순찰의 그림자|夜巡の影
明烛之影|Glimbright Shade|밝은 촛불의 그림자|明燭の影
迷你柯里安巴|Mini Cuilein-Anbar|미니 쿠일레인 앤버|ミニ・クーリーンアンバー
镇灵灯|Spirit-Warding Lamp|진령의 등불|鎮霊のランプ
镇灵炮|Spirit-Warding Cannon|진령의 포|鎮霊の砲
清露香氛|Cleardew Cologne|맑은 이슬 향수|清露フレグランス
特级冻霜芭菲|Special-Grade Frozen Parfait|특급 서리 파르페|特級フローズンパフェ
阿咚|Aedon|아에돈|エードン
惩戒敕谕|Punishment Edict|징계의 칙유|懲戒の勅諭
秘藏瓶|Treasure Flask|비장의 병|秘蔵の瓶
小型霜见雪关扉|Mini-Frostflake Seki no To|소형 서리꽃 관문|小型霜見雪関扉
天园之光|Pairidaeza's Light|천원의 빛|天園の光
天狗咒雷|Tengu Juurai|텐구 저주 번개|天狗呪雷
伏|Ambush|복|伏
金刚坏|Titanbreaker|금강괴|金剛壊
雷砾|Stormcluster|뇌력|雷礫
鸣草结标|Thundergrass Mark|명초 표식|鳴草の結標
露米捶捶乱打|Lumi Pound-Pound Pummeler|루미 마구 두드리기|ルミのポカポカ乱打
舞步|Dance Move|춤 스텝|ステップ
棱晶谐振炮|Prismatic Resonance Cannon|프리즘 공진포|プリズム共振砲
游鱼|Swimming Fish|헤엄치는 물고기|泳ぐ魚
风风轮|Fuufuu Windwheel|후우후우 풍차|ふうふう風車
风风轮舞踢|Fuufuu Whirlwind Kick|후우후우 회전 발차기|ふうふう旋風蹴り
不动流|Fudou Style|부동류|不動流
真空弹|Vacuum Slugger|진공탄|真空弾
晶刃|Crystal Blade|결정 칼날|晶刃
禁|Forbidden|금|禁
风灵作成|Wind Spirit Creation|바람의 정령 작성|風霊作成
空居|Kuugo|공거|空居
刀风界|Toufuukai|도풍계|刀風界
不生断|Fushoudan|불생단|不生断
惩戒|Rebuke|징계|懲戒
强化斥逐拳|Enhanced Repelling Fists|강화 척축권|強化斥逐拳
节拍|Beat|박자|ビート
烈阳之嗣|Heir of the Sun|태양의 후예|烈陽の嗣
阳炎矢|Sunfire Arrow|양염 화살|陽炎の矢
露滴|Dewdrop|이슬방울|露滴
海人化羽|Kaijin Uka|해인화우|海人化羽
神里流|Kamisato Art|카미사토류|神里流
水囿|Suiyuu|수유|水囿
爆|Blast|폭|爆
`

const reactions = `
感电|Electro-Charged|감전|感電
超载|Overloaded|과부하|過負荷
蒸发|Vaporize|증발|蒸発
融化|Melt|융해|溶解
激化|Catalyze|격화|激化
剧变|Transformative|격변|転化
增幅|Amplifying|증폭|増幅
蔓激化|Spread|발산|草激化
原激化|Quicken|활성|原激化
超激化|Aggravate|촉진|超激化
超导|Superconduct|초전도|超電導
燃烧|Burning|연소|燃焼
冻结|Frozen|빙결|凍結
碎冰|Shatter|쇄빙|氷砕き
延长冻结|Freeze Extend|빙결 연장|凍結延長
丰穰之核|Bountiful Core|풍요의 핵|豊穣の核
绽放|Bloom|개화|開花
烈绽放|Burgeon|발화|烈開花
超绽放|Hyperbloom|만개|超開花
月感电|Lunar-Charged|달 감전|月感電
月绽放|Lunar-Bloom|달 개화|月開花
月结晶|Lunar-Crystallize|달 결정|月結晶
星扩散|Stellar Swirl|별 확산|星拡散
星超导|Stellar-Conduct|별 초전도|星電導
扩散|Swirl|확산|拡散
结晶|Crystallize|결정|結晶
{0}扩散|{0} Swirl|{0} 확산|{0}拡散
{0}结晶|{0} Crystallize|{0} 결정|{0}結晶
其他反应|Other reaction|기타 반응|その他の反応
反应|Reaction|반응|反応
星反应|Stellar Glimmer|별빛 반응|星反応
月反应|Lunar reaction|달 반응|月反応
共算|Shared|공동 계산|合算
直伤|Direct|직접 피해|直接ダメージ
燃料|Fuel|연료|燃料
无|None|없음|なし
未记录|Not recorded|미기록|未記録
{0}抗性|{0} RES|{0} 내성|{0}耐性
{0}抗性降低|{0} RES reduced|{0} 내성 감소|{0}耐性低下
目标{0}抗性 {1}|Target {0} RES {1}|대상 {0} 내성 {1}|目標の{0}耐性 {1}
目标防御力 {0}|Target DEF {0}|대상 방어력 {0}|目標の防御力 {0}
{0}抗性 {1}|{0} RES {1}|{0} 내성 {1}|{0}耐性 {1}
全元素与物理抗性|All Elemental and Physical RES|모든 원소 및 물리 내성|全元素・物理耐性
全元素与物理抗性 {0}|All Elemental and Physical RES {0}|모든 원소 및 물리 내성 {0}|全元素・物理耐性 {0}
{0} {1}U|{0} {1}U|{0} {1}U|{0} {1}U
`

const effects = `
伤害加成|DMG Bonus|피해 보너스|ダメージ加成
元素爆发伤害加成|Elemental Burst DMG|원소폭발 피해|元素爆発ダメージ
元素战技伤害加成|Elemental Skill DMG|원소전투 스킬 피해|元素スキルダメージ
战技与爆发伤害加成|Skill & Burst DMG|스킬·폭발 피해|スキル・爆発ダメージ
普攻伤害加成|Normal Attack DMG|일반 공격 피해|通常攻撃ダメージ
普通攻击伤害加成|Normal Attack DMG|일반 공격 피해|通常攻撃ダメージ
重击伤害加成|Charged Attack DMG|강공격 피해|重撃ダメージ
普攻与重击伤害加成|Normal & Charged Attack DMG|일반·강공격 피해|通常・重撃ダメージ
普攻、重击与下落伤害加成|Normal, Charged & Plunging Attack DMG|일반·강·낙하 공격 피해|通常・重撃・落下ダメージ
下落攻击伤害加成|Plunging Attack DMG|낙하 공격 피해|落下攻撃ダメージ
普攻与爆发伤害加成|Normal Attack & Burst DMG|일반 공격·폭발 피해|通常攻撃・爆発ダメージ
星烁反应伤害加成|Stellar Glimmer DMG|별빛 반응 피해|星反応ダメージ
丰穰之核伤害加成|Bountiful Core DMG|풍요의 핵 피해|豊穣の核ダメージ
绽放、超绽放、烈绽放伤害加成|Bloom, Hyperbloom & Burgeon DMG|개화·만개·발화 피해|開花・超開花・烈開花ダメージ
灭净三业伤害加成|Tri-Karma Purification DMG|삼업 정화 피해|滅浄三業ダメージ
月反应加成|Lunar reaction bonus|달 반응 보너스|月反応ボーナス
基础伤害加成|Base DMG Bonus|기본 피해 보너스|基礎ダメージ加成
基础伤害加成 {0}|Base DMG Bonus {0}|기본 피해 보너스 {0}|基礎ダメージ加成 {0}
基础伤害加成：{0}|Base DMG Bonus: {0}|기본 피해 보너스: {0}|基礎ダメージ加成：{0}
攻击加成|ATK Bonus|공격력 보너스|攻撃力ボーナス
精通加成|EM Bonus|원마 보너스|熟知ボーナス
精通分享|EM share|원마 공유|熟知共有
精通|EM|원마|熟知
队伍增益|Team buff|파티 버프|チームバフ
减抗|RES reduction|내성 감소|耐性低下
增伤|DMG Bonus|피해 증가|ダメージ増加
普攻加成|Normal Attack bonus|일반 공격 보너스|通常攻撃ボーナス
扩散增伤|Swirl DMG|확산 피해|拡散ダメージ
下落攻击增益|Plunging Attack buff|낙하 공격 버프|落下攻撃バフ
队友加成|Teammate bonus|파티원 보너스|味方からのバフ
双{0}共鸣|{0} Resonance|{0} 공명|{0}共鳴
瞬时触发|Instant trigger|즉시 발동|瞬時発動
瞬时触发 · 产生微粒|Instant trigger · Generates particles|즉시 발동 · 입자 생성|瞬時発動 · 粒子生成
产生 {0} 颗{1}微粒|Generates {0} {1} particles|{1} 입자 {0}개 생성|{1}粒子を{0}個生成
重置战技冷却|Resets Skill cooldown|스킬 쿨타임 초기화|スキルのクールタイムをリセット
护盾量 {0}|Shield {0}|보호막 {0}|シールド量 {0}
保护当前场上角色|Protects the active character|현재 필드 캐릭터 보호|フィールド上のキャラを保護
敌方标记|Enemy mark|적 표식|敵の刻印
目标未区分|Target not identified|대상 미구분|目標未区別
未识别效果|Unidentified effect|미확인 효과|未識別の効果
流荡风旋|Drifting Vortex|떠도는 소용돌이|流蕩の風渦
引爆|Detonation|폭발|起爆
{0} 级|Level {0}|{0}레벨|レベル {0}
{0} 级 · 计数 {1}|Level {0} · {1} stacks|{0}레벨 · {1}스택|レベル {0} · {1}層
计数 {0}|{0} stacks|{0}스택|{0}層
冰神四突升级|Upgraded by Anastasya's Ascension 4 Passive|얼음 신 4차 돌파로 강화|氷神の第4段階突破で強化
魔导|Hexerei|마도|魔導
战技效果|Skill effect|스킬 효과|スキル効果
爆发效果|Burst effect|폭발 효과|爆発効果
队伍星烁反应伤害提高|Raises the team's Stellar Glimmer DMG|파티의 별빛 반응 피해 증가|チームの星反応ダメージアップ
可解封|Can break seals|봉인 해제 가능|封印解除可能
封存|Sealed|봉인|封印
封存 {0} 次|{0} seals|봉인 {0}회|封印 {0}回
暂时无法切入，回能和冷却继续|Cannot take the field for now. Energy and cooldowns continue.|잠시 교체할 수 없으며 충전과 쿨타임은 계속됩니다|一時的に登場不可。エネルギー回復とクールタイムは継続
裁灭可用|Doom ready|심판 사용 가능|裁滅使用可能
额外裁灭可用|Extra Doom ready|추가 심판 사용 가능|追加裁滅使用可能
切换至该队友的第一次输入会施放裁灭|The first input after swapping to this ally casts Doom|이 파티원으로 교체 후 첫 입력 시 심판 발동|この味方へ交代後の最初の操作で裁滅を発動
解封后|After unsealing|봉인 해제 후|封印解除後
荣勋|Accolades|명예|勲功
荣勋转移|Accolades transfer|명예 이전|勲功の移行
荣耀|Honor|영광|栄耀
慈爱|Love|자애|慈愛
持续 {0} 秒|Lasts {0}s|{0}초 지속|{0}秒継続
女仆|Maid|하녀|侍女
御前护卫|Royal Guard|호위자|護衛の侍女
清扫者|Cleaner|소탕자|掃討の侍女
辉映与女仆形态决定实际增益|The buff depends on Radiance and her maid form|버프는 섬광과 하녀 형태에 따라 결정|輝映と侍女形態でバフが決まる
可长按转为清扫者|Hold to switch to Cleaner|홀드하면 소탕자로 전환|長押しで掃討の侍女に切替
雷霰急袭|Thunderhail Assault|뇌산 급습|雷霰急襲
风抗降低|Anemo RES reduced|바람 내성 감소|風耐性低下
前台角色元素精通提高|Raises the active character's EM|필드 캐릭터의 원소 마스터리 증가|フィールド上のキャラの元素熟知アップ
攻击力提高|ATK increased|공격력 증가|攻撃力アップ
攻击力进一步提高|ATK increased further|공격력 추가 증가|攻撃力さらにアップ
领域计时，属性加成另计|Field duration. The stat bonus is listed separately.|영역 지속 시간, 스탯 보너스는 별도 표시|フィールドの継続時間。ステータス加算は別途
剑雨连携|Raincutter|검우 연계|剣雨連携
雨帘剑|Rain Swords|우렴검|雨すだれの剣
前台角色伤害加成随时间提高|The active character's DMG rises over time|필드 캐릭터의 피해가 시간에 따라 증가|フィールド上のキャラのダメージが時間経過で上昇
奥兹在场|Oz on field|오즈 활동 중|オズ出現中
流风秋野|Autumn Whirlwind|가을 들녘의 바람|流風秋野
禁·风灵作成·柒伍同构贰型|Forbidden Creation - Isomer 75 / Type II|금지된 바람의 정령 작성-75동구Ⅱ형|禁・風霊作成・七五同構弐型
清净之园囿|Garden of Purity|청정한 정원|清浄の園
近战状态|Melee Stance|근접 상태|近接状態
净天水环|Tranquility Aura|평온의 물고리|浄天の水環
圣言述咏·众心为月|Dominus Vobiscum · Hearts as the Moon|성언 영창·모든 마음이 달로|聖言述詠・衆心は月
金杯的丰馈|Golden Chalice's Bounty|금잔의 풍요|金杯の恵み
绽放转为丰穰之核|Bloom creates Bountiful Cores|개화가 풍요의 핵으로 전환|開花が豊穣の核に変化
受到草元素攻击后提高元素精通|EM increases when hit by Dendro|풀 원소 공격을 받으면 원소 마스터리 증가|草元素攻撃を受けると元素熟知アップ
白化法·如光流变|Principle of Purity: As the Light Shifts|백화법·빛처럼 흐르는 변화|白化法・光の如き流変
辉映精通|Radiance EM|섬광 원마|輝映の熟知
辉映减冰抗|Radiance Cryo RES reduction|섬광 얼음 내성 감소|輝映の氷耐性低下
辉映期间提升当前场上角色的元素精通|Raises the active character's EM during Radiance|섬광 동안 필드 캐릭터의 원소 마스터리 증가|輝映中、フィールド上のキャラの元素熟知アップ
晶质调合|Crystal Blend|결정 조합|晶質調合
元素精通提高|EM increased|원소 마스터리 증가|元素熟知アップ
自身元素精通提高|Own EM increased|자신의 원소 마스터리 증가|自身の元素熟知アップ
全队元素精通提高|Team EM increased|파티 전체 원소 마스터리 증가|チーム全員の元素熟知アップ
元素充能效率提高|Energy Recharge increased|원소 충전 효율 증가|元素チャージ効率アップ
白冕的遗礼|Legacy of the White Crown|하얀 왕관의 유산|白冠の遺礼
星烁反应暴击伤害提高|Stellar Glimmer CRIT DMG increased|별빛 반응 치명타 피해 증가|星反応の会心ダメージアップ
叛弃之风|Forsaken Wind|저버린 바람|叛棄の風
星扩散伤害提高|Stellar Swirl DMG increased|별 확산 피해 증가|星拡散ダメージアップ
侍者的律准|The Attendant's Rule|시종의 규율|侍者の律準
前台星超导伤害提高|Active character's Stellar-Conduct DMG increased|필드 캐릭터 별 초전도 피해 증가|フィールド上のキャラの星電導ダメージアップ
破空之势|Sky-Piercing Might|하늘을 가르는 기세|破空の勢い
元素反应触发|Triggered by an elemental reaction|원소 반응으로 발동|元素反応で発動
星超导领域|Stellar-Conduct field|별 초전도 영역|星電導領域
极星辉域|Polestar Field|극지의 별영역|極星フィールド
极星辉域 · 普通增伤|Polestar Field · DMG Bonus|극지의 별영역 · 피해 증가|極星フィールド · ダメージ加成
千年的大乐章|Millennial Movement|천년의 대악장|千年の大楽章
月兆 · 满辉|Moonsign: Ascendant Gleam|달빛 징조·보름|月兆・満照
月兆 · 初辉|Moonsign: Nascent Gleam|달빛 징조·초승|月兆・初照
月兆|Moonsign|달빛 징조|月兆
满辉|Ascendant Gleam|보름|満照
初辉|Nascent Gleam|초승|初照
月反应擢升|Lunar reaction elevation|달 반응 승격|月反応の擢昇
振铃鼓舞|Rallying Bell|울리는 종의 고무|振鈴の鼓舞
冰驰|Rushing Ice|얼음 질주|氷の疾走
竹星|Starwicker|대나무별|竹星
基扬戈兹|Kiongozi|키온고지|キオンゴジ
坠日斩|Sunfell Slice|해를 떨구는 참격|墜日の斬撃
{0}件套|{0}-piece|{0}세트|{0}セット
{0}件|{0}-piece|{0}세트|{0}セット
护盾|Shield|보호막|シールド
御卫护盾|Guardian Shield|수호 보호막|御衛シールド
玉璋护盾|Jade Shield|옥장 보호막|玉璋シールド
防护|Shielding|보호|防護
{0}护盾|{0} Shield|{0} 보호막|{0}シールド
猫爪冻冻|Icy Paws|꽁꽁 냥냥 펀치|キャッツクロー
圣眷|Favonian Favor|성은|聖眷
热情拂扫|Sweeping Fervor|열정의 휩쓸기|情熱の一掃き
白曜|Obsidian|백요|白曜
光流屏障|Optical Flow Barrier|광류 장벽|光流障壁
炽光|Blazing Light|찬란한 빛|熾光
蓄雷|Stored Thunder|축뢰|蓄雷
首次上盾 {0}|First shield {0}|첫 보호막 {0}|初回シールド {0}
全场覆盖 {0}|{0} uptime|전체 가동률 {0}|全体維持率 {0}
{0} {1} 次|{0} ×{1}|{0} {1}회|{0} {1}回
{0} 命中|{0} hits|{0}타격|{0}ヒット
{0}抗在命中时为 {1}%，帧末为 {2}%|{0} RES {1}% on hit, {2}% at frame end|{0} 내성 적중 시 {1}%, 프레임 종료 시 {2}%|{0}耐性 命中時 {1}%、フレーム終了時 {2}%
`

const formulas = `
技能伤害|Talent DMG|특성 피해|天賦ダメージ
基础伤害|Base DMG|기본 피해|基礎ダメージ
基础加成|Base Bonus|기본 보너스|基礎ボーナス
防御|DEF|방어|防御
抗性|RES|내성|耐性
暴击|CRIT|치명타|会心
未暴击|Non-CRIT|치명타 아님|非会心
暴伤|CRIT DMG|치명타 피해|会心ダメージ
普通增伤|DMG Bonus|피해 보너스|ダメージ加成
反应增伤|Reaction Bonus|반응 보너스|反応ボーナス
提升|Elevation|승격|擢昇
伤害组|Damage group|피해 그룹|ダメージグループ
伤害组系数|Damage group multiplier|피해 그룹 계수|ダメージグループ係数
提升系数（擢升）|Elevation multiplier|승격 계수|擢昇係数
「提升（擢升）」是星反应 / 月反应独有的独立乘区（通常来自高命座效果），与基础伤害加成、反应增伤互相乘算。|Elevation is a separate multiplier for Stellar and Lunar reactions, usually from high constellations. It multiplies with Base DMG Bonus and Reaction Bonus.|승격은 별·달 반응 전용 독립 배율로 주로 높은 돌파에서 얻으며, 기본 피해 보너스·반응 보너스와 곱해집니다.|擢昇は星・月反応専用の独立した乗算枠です（主に高い凸効果）。基礎ダメージ加成、反応ボーナスと乗算されます。
提升加成|Elevation bonus|승격 보너스|擢昇ボーナス
提升加成来源|Elevation sources|승격 출처|擢昇の内訳
未拆分的部分|Not broken down|미분류분|内訳不明分
基础伤害加成只记录了合计。|Only the total Base DMG Bonus was recorded.|기본 피해 보너스는 합계만 기록되었습니다.|基礎ダメージ加成は合計のみ記録されています。
{0}的基础伤害加成|{0}'s Base DMG Bonus|{0}의 기본 피해 보너스|{0}の基礎ダメージ加成
{0} · {1}　{2}，上限 {3}，计入 {4}|{0} · {1}　{2}, cap {3}, counted {4}|{0} · {1}　{2}, 상한 {3}, 적용 {4}|{0} · {1}　{2}、上限 {3}、適用 {4}
部分角色的天赋只记录了加成值，缺少原始属性。|Some talents recorded only the bonus, not the stat behind it.|일부 특성은 보너스 값만 기록되어 원본 스탯이 없습니다.|一部の天賦は加算値のみ記録され、元のステータスがありません。
其他反应加成|Other Reaction Bonus|기타 반응 보너스|その他の反応ボーナス
本击暴击判定|the CRIT roll of this hit|이 타격의 치명타 판정|このヒットの会心判定
暴击判定|CRIT roll|치명타 판정|会心判定
暴击系数|CRIT multiplier|치명타 계수|会心係数
未暴击，暴伤 {0} 不参与|Non-CRIT, CRIT DMG {0} not applied|치명타 아님, 치명타 피해 {0} 미적용|非会心のため会心ダメージ {0} は不参加
暴击率 {0}，本击暴击。暴击率只用于判定。|CRIT Rate {0}. This hit was a CRIT. CRIT Rate only decides the roll.|치명타 확률 {0}, 치명타 발생. 확률은 판정에만 쓰입니다.|会心率 {0}、このヒットは会心。会心率は判定のみに使用。
暴击率 {0}，本击未暴击。暴击率只用于判定。|CRIT Rate {0}. This hit was not a CRIT. CRIT Rate only decides the roll.|치명타 확률 {0}, 치명타 아님. 확률은 판정에만 쓰입니다.|会心率 {0}、このヒットは非会心。会心率は判定のみに使用。
本击暴击。暴击率只用于判定。|This hit was a CRIT. CRIT Rate only decides the roll.|치명타 발생. 확률은 판정에만 쓰입니다.|このヒットは会心。会心率は判定のみに使用。
本击未暴击。暴击率只用于判定。|This hit was not a CRIT. CRIT Rate only decides the roll.|치명타 아님. 확률은 판정에만 쓰입니다.|このヒットは非会心。会心率は判定のみに使用。
暴击率来源|CRIT Rate sources|치명타 확률 출처|会心率の内訳
暴击伤害来源|CRIT DMG sources|치명타 피해 출처|会心ダメージの内訳
面板合计 {0}，暴击率判定范围 0%–100%。|Stat total {0}. The roll uses 0%–100%.|스탯 합계 {0}, 판정 범위는 0%–100%.|合計 {0}。判定範囲は 0%–100%。
防御系数|DEF multiplier|방어 계수|防御係数
无视防御|Ignore DEF|방어 무시|防御無視
无视防御 {0}|Ignore DEF {0}|방어 무시 {0}|防御無視 {0}
本击无视目标 100% 防御。|This hit ignores 100% of the target's DEF.|이 타격은 대상 방어력을 100% 무시합니다.|このヒットは目標の防御を100%無視します。
反应伤害默认无视目标 100% 防御。|Reaction DMG always ignores 100% of the target's DEF.|반응 피해는 항상 대상 방어력을 100% 무시합니다.|反応ダメージは常に目標の防御を100%無視します。
防御区使用引擎记录的系数。|The DEF multiplier is the one the engine recorded.|방어 계수는 엔진 기록값을 사용합니다.|防御係数はエンジンの記録値を使用。
角色等级 {0} + 100，目标等级 {1} + 100。防御修正 {2}，无视防御 {3}。|Character Lv. {0} + 100, target Lv. {1} + 100. DEF change {2}, ignore DEF {3}.|캐릭터 레벨 {0} + 100, 대상 레벨 {1} + 100. 방어 보정 {2}, 방어 무시 {3}.|キャラLv.{0} + 100、目標Lv.{1} + 100。防御補正 {2}、防御無視 {3}。
防御修正|DEF change|방어 보정|防御補正
防御修正来源|DEF change sources|방어 보정 출처|防御補正の内訳
来自技能或命座的无视防御效果。|Ignore DEF from talents or constellations.|특성 또는 별자리의 방어 무시 효과.|天賦または命ノ星座による防御無視。
实际抗性|Final RES|실제 내성|実際の耐性
实际抗性来源|Final RES sources|실제 내성 출처|実際の耐性の内訳
抗性系数|RES multiplier|내성 계수|耐性係数
{0}抗 {1}，负抗性部分折半。|{0} RES {1}. Negative RES counts at half.|{0} 내성 {1}, 음수 내성은 절반만 적용.|{0}耐性 {1}。マイナス分は半減。
{0}抗 {1}，抗性达到 75%。|{0} RES {1}, at or above 75%.|{0} 내성 {1}, 75% 이상.|{0}耐性 {1}、75%以上。
{0}抗 {1}。|{0} RES {1}.|{0} 내성 {1}.|{0}耐性 {1}。
技能倍率|Talent multiplier|특성 계수|天賦倍率
倍率项|multiplier term|배율 항목|倍率項
辉域倍率|Polestar multiplier|별영역 계수|極星倍率
反应系数|Reaction coefficient|반응 계수|反応係数
极星辉域 {0} 层（×1）|Polestar Field {0} stacks (×1)|극지의 별영역 {0}스택 (×1)|極星フィールド {0}層（×1）
当前极星辉域为 0 层（未触发或尚未完成首次 4 秒周期结算），基础倍率为 ×1。1–12 层公式：1.4 + 层数 × 0.05（最高 12 层 ×2）。|The Polestar Field has 0 stacks: not triggered, or its first 4s cycle has not settled. The multiplier is ×1. At 1–12 stacks it is 1.4 + stacks × 0.05, up to ×2.|극지의 별영역 0스택 (미발동 또는 첫 4초 주기 미정산), 배율 ×1. 1–12스택: 1.4 + 스택 × 0.05 (최대 ×2).|極星フィールドは0層（未発動、または最初の4秒周期が未決算）、倍率は×1。1–12層：1.4 + 層数 × 0.05（最大×2）。
极星辉域 {0} 层：1 层起为 ×1.45，每多 1 层 +0.05（上限 12 层 ×2）。每 4 秒按上一周期领域内冰/雷元素附着次数结算层数。|Polestar Field at {0} stacks. It starts at ×1.45 and gains 0.05 per stack, up to ×2 at 12. Stacks settle every 4s from the Cryo and Electro applied in the last cycle.|극지의 별영역 {0}스택: 1스택 ×1.45, 스택당 +0.05 (12스택 ×2). 4초마다 직전 주기의 얼음·번개 부착 횟수로 정산합니다.|極星フィールド {0}層：1層で×1.45、1層ごとに+0.05（12層で×2）。4秒ごとに直前の周期の氷・雷付着回数で決算。
月感电直伤固定反应系数为 ×3。|Direct Lunar-Charged DMG has a fixed coefficient of ×3.|달 감전 직접 피해의 반응 계수는 ×3으로 고정.|月感電の直接ダメージの反応係数は×3固定。
月结晶直伤固定反应系数为 ×1.6。|Direct Lunar-Crystallize DMG has a fixed coefficient of ×1.6.|달 결정 직접 피해의 반응 계수는 ×1.6으로 고정.|月結晶の直接ダメージの反応係数は×1.6固定。
星扩散直伤系数为 1 + 额外星扩散系数。|The direct Stellar Swirl coefficient is 1 + extra Stellar Swirl coefficient.|별 확산 직접 피해 계수는 1 + 추가 별 확산 계수.|星拡散の直接ダメージ係数は 1 + 追加星拡散係数。
反应基础伤害|Reaction Base DMG|반응 기본 피해|反応基礎ダメージ
星反应增伤|Stellar Reaction Bonus|별빛 반응 보너스|星反応ボーナス
月反应增伤|Lunar Reaction Bonus|달 반응 보너스|月反応ボーナス
星反应增伤 {0}|Stellar Reaction Bonus {0}|별빛 반응 보너스 {0}|星反応ボーナス {0}
月反应增伤 {0}|Lunar Reaction Bonus {0}|달 반응 보너스 {0}|月反応ボーナス {0}
反应增伤 {0}|Reaction Bonus {0}|반응 보너스 {0}|反応ボーナス {0}
反应增伤系数|Reaction Bonus multiplier|반응 보너스 계수|反応ボーナス係数
精通加成与反应增伤相加。普通元素增伤和通用增伤不参与。|EM Bonus adds to Reaction Bonus. Elemental and general DMG Bonus do not apply.|원마 보너스와 반응 보너스는 합산. 원소·공통 피해 보너스는 미적용.|熟知ボーナスと反応ボーナスは加算。元素・汎用ダメージ加成は不参加。
暴击前伤害|DMG before CRIT|치명타 전 피해|会心前ダメージ
激化附加伤害|Catalyze additive DMG|격화 추가 피해|激化の加算ダメージ
剧变基础伤害|Transformative Base DMG|격변 기본 피해|転化の基礎ダメージ
激化加成|Catalyze Bonus|격화 보너스|激化ボーナス
剧变加成|Transformative Bonus|격변 보너스|転化ボーナス
等级基数|Level base|레벨 기준값|レベル基数
反应倍率|Reaction multiplier|반응 배율|反応倍率
等级 {0} 对应基数 {1}，反应倍率 ×{2}。|Lv. {0} base {1}, reaction multiplier ×{2}.|레벨 {0} 기준값 {1}, 반응 배율 ×{2}.|Lv.{0} の基数 {1}、反応倍率 ×{2}。
等级 {0} 对应基数 {1}，反应系数 ×{2}。|Lv. {0} base {1}, reaction coefficient ×{2}.|레벨 {0} 기준값 {1}, 반응 계수 ×{2}.|Lv.{0} の基数 {1}、反応係数 ×{2}。
附加基础伤害|Additive Base DMG|추가 기본 피해|加算基礎ダメージ
其他附加基础伤害|Other additive Base DMG|기타 추가 기본 피해|その他の加算基礎ダメージ
缺少反应分项，使用记录的附加伤害。|The reaction breakdown is missing, so the recorded additive DMG is used.|반응 세부 항목이 없어 기록된 추가 피해를 사용합니다.|反応の内訳がないため、記録された加算ダメージを使用。
反应伤害分项|the reaction DMG breakdown|반응 피해 세부 항목|反応ダメージの内訳
通用及技能增伤|General & talent DMG Bonus|공통·특성 피해 보너스|汎用・天賦ダメージ加成
增伤合计|Total DMG Bonus|피해 보너스 합계|ダメージ加成の合計
增幅前伤害|DMG before amplifying|증폭 전 피해|増幅前ダメージ
额外增幅加成|Extra amplifying bonus|추가 증폭 보너스|追加増幅ボーナス
基础反应倍率|Base reaction multiplier|기본 반응 배율|基礎反応倍率
总增幅倍率|Total amplifying multiplier|총 증폭 배율|合計増幅倍率
总增幅|Total amplifying|총 증폭|合計増幅
精通增幅|EM amplifying|원마 증폭|熟知増幅
反应加成|Reaction Bonus|반응 보너스|反応ボーナス
{0}倍率|{0} multiplier|{0} 배율|{0}倍率
{0}缺少反应基数，仅能复算加权部分。|{0} has no reaction base recorded, so only the weighted part can be recalculated.|{0}의 반응 기준값이 없어 가중치 부분만 재계산합니다.|{0}の反応基数がないため、加重部分のみ再計算。
独立倍率|Separate multiplier|독립 배율|独立倍率
{0}的个人伤害|{0}'s own DMG|{0}의 개인 피해|{0}の個人ダメージ
独立倍率 ×{0} 在附加伤害与提升加成之后相乘。|The separate multiplier ×{0} applies after additive DMG and elevation.|독립 배율 ×{0}은 추가 피해와 승격 뒤에 곱합니다.|独立倍率 ×{0} は加算ダメージと擢昇の後に乗算。
缺少个人贡献记录，从引擎的加权伤害开始复算。|No individual contributions were recorded, so the check starts from the engine's weighted DMG.|개인 기여 기록이 없어 엔진의 가중 피해부터 재계산합니다.|個人の寄与記録がないため、エンジンの加重ダメージから再計算。
缺少各角色的贡献记录|No individual contributions recorded|캐릭터별 기여 기록 없음|各キャラの寄与記録なし
加权伤害|Weighted DMG|가중 피해|加重ダメージ
权重|Weight|가중치|重み
{0}权重|{0} weight|{0} 가중치|{0}の重み
共算加权合计|Shared weighted total|공동 가중 합계|合算の加重合計
每位角色单独判定暴击，按伤害排序加权，目标抗性只计一次。|Each character rolls CRIT alone, contributions are weighted by size, and RES applies once.|캐릭터별로 치명타를 판정하고 피해 순으로 가중하며, 대상 내성은 한 번만 적용합니다.|キャラごとに会心を判定し、ダメージ順に加重。目標の耐性は一度だけ適用。
共算基础伤害|Shared Base DMG|공동 기본 피해|合算の基礎ダメージ
最终伤害|Final DMG|최종 피해|最終ダメージ
本击计算记录|the calculation record of this hit|이 타격의 계산 기록|このヒットの計算記録
缺少本击计算记录|No calculation was recorded for this hit|이 타격의 계산 기록 없음|このヒットの計算記録なし
有效伤害|a valid DMG value|유효한 피해|有効なダメージ
缺少{0}，无法完整复算。|Missing {0}, so this hit cannot be fully recalculated.|{0}이(가) 없어 완전히 재계산할 수 없습니다.|{0}がないため、完全には再計算できません。
本段仅含固定伤害，不计反应与精通加成|Fixed DMG only, without reaction or EM bonuses|고정 피해만 포함, 반응·원마 보너스 제외|固定ダメージのみ。反応・熟知ボーナスは対象外
不计普通元素与通用增伤|Elemental and general DMG Bonus do not apply|원소·공통 피해 보너스 미적용|元素・汎用ダメージ加成は対象外
{0}的增益来源|{0}'s buff sources|{0}의 버프 출처|{0}のバフの内訳
角色、突破与武器基础属性|Character, ascension & weapon base stats|캐릭터·돌파·무기 기본 스탯|キャラ・突破・武器の基礎ステータス
角色与武器基础属性|Character & weapon base stats|캐릭터·무기 기본 스탯|キャラ・武器の基礎ステータス
攻击自带附加值|Built-in additive DMG|공격 자체 추가값|攻撃固有の加算値
技能快照增伤|Snapshotted DMG Bonus|스냅샷 피해 보너스|スナップショットのダメージ加成
夜魂加成|Nightsoul bonus|밤혼 보너스|夜魂ボーナス
触发反应|Triggered by reaction|반응 발동|反応発動
精{0}|R{0}|{0}재련|精錬{0}
精炼 {0}|R{0}|{0}재련|精錬{0}
精炼|Refinement|재련|精錬
目标基础抗性|Target base RES|대상 기본 내성|目標の基礎耐性
目标基础防御修正|Target base DEF change|대상 기본 방어 보정|目標の基礎防御補正
角色基础|Character base|캐릭터 기본|キャラ基礎
角色突破|Character ascension|캐릭터 돌파|キャラ突破
副属性|Secondary stat|부가 옵션|サブステータス
武器副属性|Weapon secondary stat|무기 부가 옵션|武器のサブステータス
角色突破与武器副属性|Ascension & weapon secondary stat|돌파·무기 부가 옵션|突破・武器のサブステータス
圣遗物主副词条|Artifact stats|성유물 옵션|聖遺物のメイン・サブ
旅行者剧情加成|Traveler story bonus|여행자 스토리 보너스|旅人ストーリーボーナス
星反应天赋|Stellar Glimmer talent|별빛 반응 특성|星反応の天賦
月反应天赋|Lunar reaction talent|달 반응 특성|月反応の天賦
`

const energy = `
元素能量|Energy|원소 에너지|元素エネルギー
战意|Fighting Spirit|전의|戦意
蛇之狡谋|Serpent's Subtlety|뱀의 계략|蛇の狡智
普通 Q|Regular Q|일반 Q|通常Q
战意 Q|Fighting Spirit Q|전의 Q|戦意Q
伤害 Q|Damage Q|피해 Q|ダメージQ
强化 Q|Enhanced Q|강화 Q|強化Q
特殊 Q|Special Q|특수 Q|特殊Q
{0} 资源与冷却就绪|{0} ready|{0} 준비 완료|{0} 準備完了
施放{0}|Cast {0}|{0} 시전|{0}発動
溢出 {0}|{0} overflow|초과 {0}|超過 {0}
直接回能|Direct energy|직접 충전|直接回復
双雷共鸣|Electro Resonance|번개 공명|雷共鳴
微粒|Particles|입자|粒子
{0}微粒 ×{1}|{0} particles ×{1}|{0} 입자 ×{1}|{0}粒子 ×{1}
飞行中|in flight|비행 중|飛行中
{0}接球|{0} catches|{0} 획득|{0}が回収
前台|On-field|필드 캐릭터|フィールド上
战技持续消耗|Skill upkeep|스킬 지속 소모|スキルの継続消費
离场或战技结束|Left the field or Skill ended|퇴장 또는 스킬 종료|退場またはスキル終了
吸收虚境裂隙|Absorbed Void Rift|허경 균열 흡수|虚境の裂け目を吸収
消耗夜魂值|Nightsoul points spent|밤혼 소모|夜魂値を消費
普攻命中|Normal Attack hit|일반 공격 적중|通常攻撃命中
普攻或重击命中|Normal or Charged Attack hit|일반 공격 또는 강공격 적중|通常攻撃または重撃命中
远程元素爆发返还|Ranged Burst refund|원거리 폭발 환급|遠距離爆発の返還
落雷|Falling Thunder|낙뢰|落雷
雷之印|Electro Sigil|번개 인장|雷の印
魔导天赋|Hexerei talent|마도 특성|魔導の天賦
翻滚|Roll|구르기|ローリング
踢击|Kick|발차기|キック
冲撞|Ram|돌진|突進
丰穰勾玉|Abundance Amulet|풍요의 곡옥|豊穣の勾玉
敌人伤害阈值掉球|Enemy HP threshold drop|적 HP 구간 입자|敵のHP閾値ドロップ
敌人定时掉球|Timed enemy drop|적 주기적 입자|敵の定期ドロップ
西风系列武器|Favonius weapon|페보니우스 무기|西風シリーズ武器
技能产球|Skill particles|스킬 입자|スキルの粒子生成
施放记录数量和原版动作日志不符|Recorded casts do not match the action log|시전 기록 수가 행동 로그와 다릅니다|発動記録の数が行動ログと一致しません
无法确认第 {0} 帧的 Q 施放者|Could not identify who cast Q at frame {0}|{0}프레임 Q 시전자를 확인할 수 없습니다|{0}フレームのQ発動者を特定できません
{0} 第 {1} 帧的 Q 未通过资源和冷却校验|{0}'s Q at frame {1} failed the energy and cooldown check|{0}의 {1}프레임 Q가 자원·쿨타임 검증에 실패했습니다|{0}の{1}フレームのQがエネルギー・クールタイム検証に不合格
{0} 的回能明细未能解释全部资源变化，请以逐帧实测为准|{0}'s energy sources do not explain every change. Trust the frame data.|{0}의 충전 내역이 모든 변화를 설명하지 못합니다. 프레임 데이터를 기준으로 하세요|{0}の回復内訳では全ての変化を説明できません。フレーム実測を優先してください
切人冷却|Swap cooldown|교체 쿨타임|交代クールタイム
爆发冷却|Burst cooldown|폭발 쿨타임|爆発クールタイム
战技冷却|Skill cooldown|스킬 쿨타임|スキルクールタイム
体力不足|Not enough stamina|스태미나 부족|スタミナ不足
能量不足|Not enough energy|에너지 부족|エネルギー不足
角色机制不完整|Character mechanics incomplete|캐릭터 메커니즘 미완성|キャラの仕組みが未完成
`

const mechanics = `
双火 · 攻击力 +25%|Fervent Flames · ATK +25%|열정의 불꽃 · 공격력 +25%|熱誠の炎 · 攻撃力+25%
双水 · 生命值 +25%|Soothing Water · HP +25%|치유의 물 · HP +25%|癒しの水 · HP+25%
双冰 · 冰附着或冻结时暴击率 +15%|Shattering Ice · CRIT Rate +15% vs Cryo or Frozen|분쇄의 얼음 · 얼음 부착·빙결 시 치확 +15%|粉砕の氷 · 氷付着・凍結時に会心率+15%
双雷 · 反应产球|High Voltage · Reactions make particles|강력한 번개 · 반응 시 입자 생성|強力な雷 · 反応で粒子生成
双草 · 精通 +50，反应后追加|Sprawling Greenery · EM +50, more after reactions|무성한 초목 · 원마 +50, 반응 후 추가|蔓生の草 · 熟知+50、反応後に追加
双风 · 体力消耗和冷却降低|Impetuous Winds · Less stamina use and cooldown|신속의 바람 · 스태미나 소모·쿨타임 감소|迅速の風 · スタミナ消費とCT短縮
双岩 · 条件增伤与减岩抗|Enduring Rock · Shielded DMG and Geo RES shred|불멸의 바위 · 조건부 피해 증가·바위 내성 감소|不動の岩 · 条件付きダメージ増加と岩耐性低下
已完成魔导课业|Witch’s Homework complete|마녀의 과제 완료|魔女の課題クリア
启用角色的星反应强化|Stellar Glimmer upgrade on|캐릭터의 별빛 반응 강화 적용|キャラの星反応強化を有効化
须弥主线加成|Sumeru Archon Quest bonus|수메르 마신 임무 보너스|スメール魔神任務ボーナス
丝柯克传说任务加成|Skirk Story Quest bonus|스커크 전설 임무 보너스|スカーク伝説任務ボーナス
真月剧情加成|True Moon story bonus|진월 스토리 보너스|真月ストーリーボーナス
未开启月反应转换|Lunar reactions not unlocked|달 반응 전환 미적용|月反応への変換が未開放
星反应缺少雷或风|Stellar Glimmers need Electro or Anemo|별빛 반응에 번개 또는 바람 필요|星反応には雷か風が必要
星反应缺少冰|Stellar Glimmers need Cryo|별빛 반응에 얼음 필요|星反応には氷が必要
魔导 {0} 人 · 满足双魔导|Hexerei ×{0} · Duo bonus active|마도 {0}명 · 2마도 충족|魔導{0}人 · 2魔導成立
魔导 {0} 人 · 未达双魔导|Hexerei ×{0} · Duo bonus inactive|마도 {0}명 · 2마도 미충족|魔導{0}人 · 2魔導未成立
暂未模拟|Not simulated|미구현|未対応
已计入面板|In stats|스탯에 포함|ステータスに反映済み
战斗结算|In combat|전투 중 적용|戦闘中に適用
社区标准 20 词条分配（含常规双暴与充能）|The community standard: 20 rolls across CRIT and Energy Recharge|커뮤니티 표준 20유효옵 (치명·충전 포함)|コミュニティ標準の20枠（会心とチャージを含む）
常见刷本小毕业水准|A typical well-built character|일반적인 준종결 수준|一般的な準厳選の水準
高配双暴与有效属性|High CRIT and useful stats|높은 치명타와 유효 옵션|高い会心と有効ステータス
KQMS · 20 有效词条|KQMS · 20 rolls|KQMS · 20유효옵|KQMS · 20枠
小毕业 · 24 有效词条|Well-built · 24 rolls|준종결 · 24유효옵|準厳選 · 24枠
大毕业 · 30 有效词条|Min-maxed · 30 rolls|종결 · 30유효옵|厳選 · 30枠
副词条槽位已满，未能分配 {0}|Substat slots are full, so {0} was not added|부옵션 칸이 가득 차 {0}을(를) 배분하지 못했습니다|サブ枠が満杯で {0} を割り当てられません
{0} 副词条超出 5 件合法上限，已截断至 {1}|{0} is over the 5-piece limit and was cut to {1}|{0} 부옵션이 5부위 상한을 넘어 {1}(으)로 조정했습니다|{0} が5部位の上限を超えたため {1} に調整
无套装|No set|세트 없음|セットなし
原片|Recording|원본 영상|元動画
原片 · 六命冰神打桩|Recording · C6 Cryo Archon|원본 영상 · 6돌 얼음 신|元動画 · 完凸氷神
六命冰神打桩|C6 Cryo Archon|6돌 얼음 신|完凸氷神
`

const rotations = `
短轴快切|Quick swap|빠른 교체|クイックスワップ
集中爆发|Stacked Bursts|폭발 집중|爆発集中
持续输出|Sustained|지속 딜|継続火力
循环补能|Energy loop|충전 순환|エネルギー循環
菲林斯二段战技|Flins double Skill|플린스 2단 스킬|フリンズ二段スキル
兹白四段普攻|Zibai 4-hit string|자백 평타 4단|兹白通常4段
桑多涅连续重击|Sandrone Charged Attack chain|산드로네 연속 강공격|サンドローネ連続重撃
哥伦比娅月绽放|Columbina Lunar-Bloom|콜롬비나 달 개화|コロンビーナ月開花
奥黛塔二段战技|Odette double Skill|오데트 2단 스킬|オデット二段スキル
菈乌玛消耗草露|Lauma Verdant Dew|라우마 풀이슬 소모|ラウマ草露消費
奥黛塔先 Q 后 E|Odette Q before E|오데트 Q 후 E|オデット Q→E
上盾快切|Shield and swap|보호막 후 교체|シールド後すぐ交代
护卫爆发|Guard Burst|호위 폭발|護衛爆発
达妮卡上盾后省去爆发|Danica shield, no Burst|다니카 보호막만|ダニカ シールドのみ
达妮卡上盾后尝试开 Q|Danica shield, then Q|다니카 보호막 후 Q|ダニカ シールド後にQ
杜林黑龙|Durin black dragon|두린 흑룡|ドゥリン黒竜
杜林白龙|Durin white dragon|두린 백룡|ドゥリン白竜
缩短连段|Shorter combo|콤보 단축|コンボ短縮
延长连段|Longer combo|콤보 연장|コンボ延長
缩短 {0} 帧|{0}f shorter|{0}프레임 단축|{0}F短縮
延长 {0} 帧|{0}f longer|{0}프레임 연장|{0}F延長
循环缩短 {0} 帧|Loop {0}f shorter|순환 {0}프레임 단축|ループ{0}F短縮
循环延长 {0} 帧|Loop {0}f longer|순환 {0}프레임 연장|ループ{0}F延長
调整顺序|Reordered|순서 조정|順番変更
仅战技|Skill only|스킬만|スキルのみ
仅爆发|Burst only|폭발만|爆発のみ
战技与爆发|Skill and Burst|스킬과 폭발|スキルと爆発
{0}仅战技|{0} Skill only|{0} 스킬만|{0} スキルのみ
{0}仅爆发|{0} Burst only|{0} 폭발만|{0} 爆発のみ
{0}战技与爆发|{0} Skill and Burst|{0} 스킬과 폭발|{0} スキルと爆発
{0}补 E|{0} extra E|{0} 추가 E|{0} 追加E
{0}等 Q|{0} waits for Q|{0} Q 대기|{0} Q待ち
{0}祭礼|{0} Sacrificial reset|{0} 제례 초기화|{0} 祭礼リセット
接球与祭礼|Catch and Sacrificial reset|입자 획득과 제례 초기화|粒子回収と祭礼リセット
{0}起手等{1}|{0} opens after {1}|{0} {1} 후 시작|{0} {1}を待って開始
{0}开 Q等{1}|{0} Q after {1}|{0} {1} 후 Q|{0} {1}を待ってQ
{0}开始连段等{1}|{0} combo after {1}|{0} {1} 후 콤보|{0} {1}を待ってコンボ
{0}先手|{0} first|{0} 선공|{0} 先手
{0}补 A|{0} extra NA|{0} 추가 평타|{0} 追加通常
{0}先 E 后 Q|{0} E then Q|{0} E 후 Q|{0} E→Q
{0}续 E|{0} E again|{0} E 연장|{0} E延長
接续挂元素|Chained element|원소 연계 부착|元素付着を継続
错峰 {0} 帧|{0}f offset|{0}프레임 엇갈림|{0}Fずらし
尝试扩{0}|Swirl {0}|{0} 확산 시도|{0}拡散狙い
尝试双扩散|Double Swirl|이중 확산 시도|二重拡散狙い
利用残留附着|Use leftover aura|잔류 부착 활용|残留付着を利用
强化结束退场|Leave when buff ends|강화 종료 시 퇴장|強化終了で退場
{0}开局接球|{0} opening catch|{0} 시작 입자 획득|{0} 開幕回収
缺能短打 {0} A|{0} NA when low on energy|에너지 부족 시 평타 {0}|エネルギー不足時に通常{0}
{0}后置|{0} later|{0} 후순위|{0} 後置
奥兹提前续场|Early Oz refresh|오즈 조기 갱신|オズ早め更新
回切{0}|Back to {0}|{0} 재교체|{0}へ戻る
收尾抢攻|Final push|마무리 공세|ラストスパート
西风补 A|Extra NA for Favonius|페보니우스 추가 평타|西風用の追加通常
{0}Q 前×{1}、离场×{2}|{0} before Q ×{1}, on exit ×{2}|{0} Q 전 ×{1}, 퇴장 ×{2}|{0} Q前×{1}・退場×{2}
{0}Q 前×{1}|{0} before Q ×{1}|{0} Q 전 ×{1}|{0} Q前×{1}
{0}离场×{1}|{0} on exit ×{1}|{0} 퇴장 ×{1}|{0} 退場×{1}
全队查能量|Checks team energy|파티 에너지 확인|全員のエネルギー確認
提前接球|Early catch|조기 입자 획득|早めの粒子回収
接球补满|Catch to fill|입자로 완충|回収で満タン
临界补 A×{0}|Last NA ×{0}|막타 평타 ×{0}|仕上げ通常×{0}
等冷却|Wait for cooldown|쿨타임 대기|CT待ち
固定手法|Fixed rotation|고정 콤보|固定ローテ
对照组手法|Baseline rotation|기준 콤보|比較用ローテ
{0}站场 · {1}|{0} on-field · {1}|{0} 필드 · {1}|{0}表 · {1}
首轮评估|First pass|1차 평가|初回評価
首轮评估（全部队友顺序）|First pass (every order)|1차 평가 (모든 순서)|初回評価（全順番）
连段与技能深化|Refining combos and Skills|콤보와 스킬 심화|コンボとスキルを改良
逐帧诊断元素底与能量缺口|Checking auras and energy frame by frame|프레임별 부착·에너지 진단|付着とエネルギー不足をフレーム診断
反应与循环时机优化|Tuning reactions and loop timing|반응·순환 타이밍 최적화|反応とループのタイミング最適化
动态补能与切人接球优化|Tuning energy and particle catches|동적 충전·입자 획득 최적화|エネルギー補給と回収の最適化
组合入选策略|Combining the best plans|선정 전략 조합|有力案の組み合わせ
优化起手、增益与站场时间|Tuning openers, buffs and field time|시작·버프·필드 시간 최적화|開幕・バフ・表時間の最適化
独立新种子复测候选手法|Retesting candidates on new seeds|새 시드로 후보 재검증|新シードで候補を再検証
生成入选手法逐帧时间轴|Building the frame timeline|프레임 타임라인 생성|フレームタイムラインを生成
`

const errors = `
{0}应在 {1} 到 {2} 之间|{0} must be between {1} and {2}|{0}은(는) {1}~{2} 사이여야 합니다|{0}は{1}から{2}の間で指定してください
请选择收录的角色|Choose a supported character|지원되는 캐릭터를 선택하세요|対応キャラを選んでください
该角色不支持此手法|This character does not support that technique|이 캐릭터는 해당 콤보를 지원하지 않습니다|このキャラはその操作に対応していません
{0}的武器类型不符|{0} cannot use that weapon type|{0}의 무기 종류가 맞지 않습니다|{0}の武器種が一致しません
武器与角色不匹配 {0}|Weapon does not match the character: {0}|무기와 캐릭터가 맞지 않습니다: {0}|武器とキャラが一致しません：{0}
套装无效|Invalid artifact set|유효하지 않은 세트|無効なセット
请填写三个基础天赋等级|Enter all three talent levels|특성 레벨 3개를 입력하세요|天賦レベルを3つ入力してください
基础天赋等级|Talent level|특성 레벨|天賦レベル
角色等级应为 1 到 90 的整数，或 95、100|Character level must be a whole number from 1 to 90, or 95 or 100|캐릭터 레벨은 1~90의 정수 또는 95, 100이어야 합니다|キャラレベルは1～90の整数、または95・100で指定してください
武器等级|Weapon level|무기 레벨|武器レベル
初始生命值|Starting HP|시작 HP|初期HP
{0}的解锁设置无效|{0} has an invalid unlock setting|{0}의 해금 설정이 유효하지 않습니다|{0}の解放設定が無効です
请填写五件圣遗物|Enter all five artifacts|성유물 5개를 입력하세요|聖遺物を5つ入力してください
圣遗物主词条类型错误|Invalid artifact main stat|성유물 주옵션 종류 오류|聖遺物のメイン種別が不正です
圣遗物主词条|Artifact main stat|성유물 주옵션|聖遺物メイン
副词条数量错误|Wrong number of substats|부옵션 개수 오류|サブの数が不正です
圣遗物副词条类型错误|Invalid artifact substat|성유물 부옵션 종류 오류|聖遺物のサブ種別が不正です
圣遗物副词条|Artifact substat|성유물 부옵션|聖遺物サブ
{0}的第 {1} 件圣遗物有重复词条|{0}'s artifact {1} repeats a stat|{0}의 {1}번째 성유물에 중복 옵션이 있습니다|{0}の{1}番目の聖遺物に重複があります
首种子|First seed|첫 시드|初期シード
复测种子|Retest seed|재검증 시드|再検証シード
{0}须为 0 至 18446744073709551615 的十进制整数，大整数请用字符串|{0} must be a whole number from 0 to 18446744073709551615|{0}은(는) 0~18446744073709551615의 정수여야 합니다|{0}は0～18446744073709551615の整数で指定してください
队伍需要四位角色|A team needs four characters|파티에는 캐릭터 4명이 필요합니다|チームには4人必要です
队伍中角色不能重复，旅行者只能选择一位|Characters cannot repeat, and only one Traveler is allowed|캐릭터는 중복될 수 없으며 여행자는 한 명만 선택할 수 있습니다|キャラは重複不可、旅人は1人のみ選択できます
起始能量设置无效|Invalid starting energy|시작 에너지 설정 오류|初期エネルギーの設定が無効です
请选择队内角色站场|Choose the on-field character from the team|파티 내 캐릭터를 필드 딜러로 선택하세요|表に出すキャラはチーム内から選んでください
战斗秒数|Duration|전투 시간|戦闘秒数
模拟次数|Iterations|시뮬레이션 횟수|シミュレーション回数
复测次数|Retest iterations|재검증 횟수|再検証回数
切人帧数|Swap frames|교체 프레임|交代フレーム
微粒飞行帧数|Particle travel frames|입자 비행 프레임|粒子の飛行フレーム
敌人等级|Enemy level|적 레벨|敵レベル
目标数量|Number of targets|대상 수|目標数
目标间距|Target spacing|대상 간격|目標の間隔
掉球伤害间隔|Particle drop interval|입자 드롭 간격|粒子ドロップ間隔
极星辉域结算周期|Polestar Field cycle|극지의 별영역 정산 주기|極星フィールドの決算周期
对照组手法设置无效|Invalid baseline rotation|기준 콤보 설정 오류|比較用ローテの設定が無効です
对照组站场角色不在当前队伍中|The baseline's on-field character is not in this team|기준 필드 캐릭터가 현재 파티에 없습니다|比較用ローテの表キャラが現在のチームにいません
固定手法的初始站场角色不在当前队伍中|The fixed rotation starts with a character outside this team|고정 콤보의 시작 캐릭터가 현재 파티에 없습니다|固定ローテの初期キャラが現在のチームにいません
手法脚本包含当前队伍之外的角色动作|The script uses a character outside this team|스크립트에 현재 파티 외 캐릭터의 행동이 있습니다|スクリプトにチーム外のキャラの行動が含まれています
未执行完整时长或次数|The run stopped before its full length or iterations|전체 시간 또는 횟수를 완료하지 못했습니다|全時間または全回数を実行できませんでした
角色顺序不一致|Character order does not match|캐릭터 순서가 일치하지 않습니다|キャラの順番が一致しません
未能读取{0}的开场属性|Could not read {0}'s opening stats|{0}의 시작 스탯을 읽을 수 없습니다|{0}の開始ステータスを読み取れません
请使用十进制种子字符串|Use a decimal seed string|10진수 시드 문자열을 사용하세요|10進数のシード文字列を使用してください
模拟引擎版本已变化，请重启服务|The engine version changed. Restart the server.|엔진 버전이 변경되었습니다. 서버를 재시작하세요|エンジンのバージョンが変わりました。サーバーを再起動してください
所有候选均未完成。{0}|No candidate finished. {0}|완료된 후보가 없습니다. {0}|完了した候補がありません。{0}
所有候选均未完成。|No candidate finished.|완료된 후보가 없습니다.|完了した候補がありません。
`

const imports = `
第 {0} 件圣遗物主词条无效，已重置|Artifact {0} had an invalid main stat and was reset|{0}번째 성유물의 주옵션이 유효하지 않아 초기화했습니다|{0}番目の聖遺物のメインが無効のためリセットしました
第 {0} 件存在冲突副词条，已忽略重复项|Artifact {0} repeated a substat, so the copy was ignored|{0}번째 성유물의 중복 부옵션을 무시했습니다|{0}番目の重複サブを無視しました
未收录或不匹配的武器「{0}」，已回退为默认武器|Weapon “{0}” is unsupported or does not match, so the default is used|지원하지 않거나 맞지 않는 무기 “{0}” 대신 기본 무기를 사용합니다|未対応または不一致の武器「{0}」のため、既定の武器に置き換えました
未包含「{0}」状态，默认按开启处理|“{0}” was not in the file, so it is treated as on|“{0}” 상태가 없어 활성으로 처리합니다|「{0}」の状態がないため、有効として扱います
角色为 {0} 未突破，模拟按已突破处理|Character is {0} before ascension; simulated as ascended|캐릭터 {0} 미돌파 상태지만 돌파한 것으로 계산합니다|キャラは {0} 未突破ですが、突破済みとして計算します
武器为 {0} 未突破，模拟按已突破处理|Weapon is {0} before ascension; simulated as ascended|무기 {0} 미돌파 상태지만 돌파한 것으로 계산합니다|武器は {0} 未突破ですが、突破済みとして計算します
文件没写 {0} 级是否已突破，按已突破处理|The file does not say if Lv. {0} is ascended; treated as ascended|파일에 {0}레벨 돌파 여부가 없어 돌파한 것으로 처리합니다|Lv.{0}の突破状態が不明のため、突破済みとして扱います
未收录圣遗物套装「{0}」|Unsupported artifact set “{0}”|지원하지 않는 성유물 세트 “{0}”|未対応の聖遺物セット「{0}」
未收录圣遗物套装 ID {0}|Unsupported artifact set ID {0}|지원하지 않는 성유물 세트 ID {0}|未対応の聖遺物セットID {0}
仅装备了 {0} 件圣遗物，空缺部位按 0 填充|Only {0} artifacts equipped; empty slots count as 0|성유물 {0}개만 장착, 빈 부위는 0으로 채웁니다|聖遺物は{0}個のみ装備。空き部位は0として扱います
未发现已装备圣遗物，词条按 0 填充|No artifacts equipped; all stats count as 0|장착한 성유물이 없어 0으로 채웁니다|装備中の聖遺物がないため、0として扱います
仅导入已装备到角色身上的武器与圣遗物，不保存未装备背包，避免占用过多本地存储。|Only equipped weapons and artifacts are imported.|장착한 무기와 성유물만 가져옵니다.|装備中の武器と聖遺物のみ読み込みます。
Enka 返回的圣遗物副词条已按游戏面板四舍五入，累加后可能与游戏内面板存在约 ±0.3% 微小差异。|Enka rounds substats, so totals can differ from the game by about ±0.3%.|Enka 부옵션은 반올림되어 게임과 약 ±0.3% 차이가 날 수 있습니다.|Enkaのサブは四捨五入のため、ゲーム内と約±0.3%の差が出ることがあります。
文本末尾不完整，最后一名角色没有导入。请选择完整的文件。|The text ends early, so the last character was not imported. Choose the full file.|텍스트 끝이 불완전해 마지막 캐릭터를 가져오지 못했습니다. 전체 파일을 선택하세요.|テキストの末尾が不完全なため、最後のキャラを読み込めませんでした。完全なファイルを選んでください。
多余的 {0}（{1}）无法放入副词条|Extra {0} ({1}) does not fit in substats|남은 {0}({1})을(를) 부옵션에 넣을 수 없습니다|余分な {0}（{1}）をサブに割り当てられません
gcsim 仅记录总词条，系统已自动按原聚合总和拆分为合法的五件圣遗物。|gcsim records only totals, which were split into five valid artifacts.|gcsim은 합계만 기록하므로 유효한 성유물 5개로 나누었습니다.|gcsimは合計のみのため、有効な聖遺物5つに分割しました。
Enka.Network 展柜|Enka.Network showcase|Enka.Network 프로필|Enka.Network 展示
角色面板文本|Character stat text|캐릭터 스탯 텍스트|キャラのステータステキスト
gcsim 配置文本|gcsim config|gcsim 설정|gcsim 設定
武器 ID {0}|Weapon ID {0}|무기 ID {0}|武器ID {0}
Enka 数据中未找到公开的角色展柜（avatarInfoList）。请确认游戏内已开启「显示角色详情」。|No public showcase in the Enka data (avatarInfoList). Turn on “Show Character Details” in the game.|Enka 데이터에 공개 프로필(avatarInfoList)이 없습니다. 게임에서 “캐릭터 상세 정보 표시”를 켜세요.|Enkaデータに公開展示（avatarInfoList）がありません。ゲーム内で「キャラ詳細を表示」を有効にしてください。
未能识别配置格式。请粘贴 GOOD JSON、Enka.Network JSON、角色面板文本或 gcsim 配置文本。|Unknown format. Paste GOOD JSON, Enka.Network JSON, character stat text or a gcsim config.|형식을 인식할 수 없습니다. GOOD JSON, Enka.Network JSON, 캐릭터 스탯 텍스트 또는 gcsim 설정을 붙여 넣으세요.|形式を認識できません。GOOD JSON、Enka.Network JSON、キャラのステータステキスト、gcsim設定のいずれかを貼り付けてください。
未识别的 JSON 结构，仅支持 GOOD 或 Enka.Network 展柜数据。|Unknown JSON. Only GOOD and Enka.Network showcase data are supported.|지원하지 않는 JSON입니다. GOOD 또는 Enka.Network 데이터만 지원합니다.|未対応のJSONです。GOODまたはEnka.Networkのデータのみ対応しています。
请输入或拖入配置文件内容。|Paste or drop a build file.|설정 파일 내용을 입력하거나 끌어다 놓으세요.|設定ファイルを貼り付けるかドロップしてください。
JSON 解析失败，请检查文件是否完整。|Could not read the JSON. Check that the file is complete.|JSON을 읽지 못했습니다. 파일이 온전한지 확인하세요.|JSONを読み取れません。ファイルが完全か確認してください。
`

export type PhraseRow = [zh: string, en: string, ko: string, ja: string]

export const gamePhrases: PhraseRow[] = [
  labels,
  abilities,
  hits,
  reactions,
  effects,
  formulas,
  energy,
  mechanics,
  rotations,
  errors,
  imports,
].flatMap((group) =>
  group
    .trim()
    .split('\n')
    .map((line) => line.split('|') as PhraseRow),
)
