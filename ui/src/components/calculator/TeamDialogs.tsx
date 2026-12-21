import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, Pencil, Pin, Play, Trash2, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Avatar } from '@/components/common/GenshinMedia'
import { elementNames, fmt } from '@public/ui.ts'
import { aliases, recentCharacters } from '@public/roster.ts'
import { enablesStellarConduct, enablesStellarSwirl, switches } from '@public/mechanics.ts'
import { startFlags, startSettings } from '@public/settings.ts'
import { build } from '@public/builds.ts'

export function SaveTeamDialog({ open, onOpenChange, defaultName, result, existingNames = [], onSave }) {
  const [name, setName] = useState(defaultName)
  const inputRef = useRef(null)

  useEffect(() => {
    if (open) {
      setName(defaultName)
      setTimeout(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      }, 40)
    }
  }, [open, defaultName])

  const trimmed = name.trim() || defaultName
  const duplicateIndex = existingNames.findIndex(n => n === trimmed)

  function handleSubmit(e) {
    e.preventDefault()
    if (!inputRef.current?.reportValidity()) return
    onSave(trimmed, duplicateIndex >= 0 ? 'overwrite' : 'new')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,460px)]">
        <DialogHeader>
          <DialogTitle>保存队伍</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <DialogBody className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="save-team-name">队伍名称</Label>
              <Input
                ref={inputRef}
                id="save-team-name"
                maxLength={42}
                required
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              队员、配装和战斗设置都保存在此浏览器。
              {result ? `本次平均 DPS 为 ${fmt(result.best.dps)}。` : ''}
            </p>
            {duplicateIndex >= 0 && (
              <p className="rounded-lg bg-accent/50 px-2.5 py-1.5 text-xs text-primary">
                已有同名存档「{trimmed}」，可直接覆盖原存档，或另存为新条目。
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            {duplicateIndex >= 0 && (
              <Button variant="secondary" onClick={() => onSave(trimmed, 'new')}>
                另存为新档
              </Button>
            )}
            <Button type="submit">{duplicateIndex >= 0 ? '覆盖保存' : '保存'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ArchiveDialog({
  open,
  onOpenChange,
  list,
  onSaveCurrent,
  onLoad,
  onDelete,
  onRename,
  onPinBaseline,
  onImportArchives,
}) {
  const [confirmIdx, setConfirmIdx] = useState(null)
  const [query, setQuery] = useState('')
  const [editingIdx, setEditingIdx] = useState(null)
  const [editName, setEditName] = useState('')
  const [importMsg, setImportMsg] = useState('')
  const importFileRef = useRef(null)

  useEffect(() => {
    if (!open) {
      setConfirmIdx(null)
      setEditingIdx(null)
      setImportMsg('')
    }
  }, [open])

  const indexed = useMemo(() => {
    const q = query.trim().toLowerCase()
    return list
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          !q ||
          item.name?.toLowerCase().includes(q) ||
          item.names?.toLowerCase().includes(q)
      )
  }, [list, query])

  function handleExportAll() {
    const payload = { format: 'teyvat-archives', version: 1, exportedAt: new Date().toISOString(), saved: list }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    a.download = 'teyvat-saved-teams.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  function handleImportFile(file) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? ''))
        const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.saved) ? parsed.saved : null
        if (!entries) throw new Error('无效的存档备份文件')
        const valid = entries.filter(e => e?.name && Array.isArray(e?.state?.team) && e.state.team.length === 4)
        if (!valid.length) throw new Error('备份文件中没有有效队伍')
        onImportArchives?.(valid)
        setImportMsg(`已导入 ${valid.length} 支队伍存档。`)
      } catch (e) {
        setImportMsg(e.message || '导入失败')
      }
    }
    reader.readAsText(file)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,640px)]">
        <DialogHeader>
          <DialogTitle>我的队伍 ({list.length})</DialogTitle>
          <Button size="sm" onClick={onSaveCurrent}>保存当前队伍</Button>
        </DialogHeader>
        <DialogBody className="space-y-3 pt-4">
          {list.length > 0 && (
            <Input
              type="search"
              placeholder="搜索存档名称或队员…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="h-8"
            />
          )}
          {importMsg && <div className="text-xs font-medium text-primary">{importMsg}</div>}
          {indexed.length ? (
            <div className="divide-y divide-border">
              {indexed.map(({ item, idx }) => (
                <div key={idx} className="flex flex-wrap items-center gap-2 py-3">
                  <div className="min-w-0 flex-1">
                    {editingIdx === idx ? (
                      <form
                        onSubmit={e => {
                          e.preventDefault()
                          const nextName = editName.trim()
                          if (nextName) onRename?.(idx, nextName)
                          setEditingIdx(null)
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <Input
                          value={editName}
                          maxLength={42}
                          autoFocus
                          onChange={e => setEditName(e.target.value)}
                          className="h-7 text-xs"
                        />
                        <Button type="submit" size="xs">
                          <Check className="size-3.5" />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-sm text-foreground break-words">
                        <span>{item.name}</span>
                        {item.dps ? (
                          <span className="text-xs font-medium text-primary">
                            · {fmt(item.dps)} DPS
                          </span>
                        ) : null}
                      </div>
                    )}
                    <div className="mt-0.5 text-xs text-muted-foreground truncate">
                      {item.names}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {item.dps && onPinBaseline && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="直接设为对照组"
                        aria-label={`将${item.name}设为对照`}
                        onClick={() => {
                          onPinBaseline(item)
                          onOpenChange(false)
                        }}
                        className="text-muted-foreground hover:text-primary"
                      >
                        <Pin className="size-3.5" />
                      </Button>
                    )}
                    {onRename && editingIdx !== idx && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="重命名"
                        aria-label={`重命名${item.name}`}
                        onClick={() => {
                          setEditingIdx(idx)
                          setEditName(item.name)
                        }}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onLoad(item.state)
                        onOpenChange(false)
                      }}
                    >
                      载入
                    </Button>
                    {confirmIdx === idx ? (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => {
                          onDelete(idx)
                          setConfirmIdx(null)
                        }}
                      >
                        确认删除
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="删除存档"
                        onClick={() => setConfirmIdx(idx)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {list.length ? '没有匹配的存档。' : '还没有存档。点击「保存队伍」可以保留当前配置。'}
            </p>
          )}
        </DialogBody>
        <DialogFooter className="justify-between">
          <div className="flex items-center gap-2">
            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={e => {
                handleImportFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <Button variant="outline" size="sm" onClick={() => importFileRef.current?.click()}>
              <Upload className="size-3.5" />
              导入备份
            </Button>
            <Button variant="outline" size="sm" disabled={!list.length} onClick={handleExportAll}>
              <Download className="size-3.5" />
              导出备份
            </Button>
          </div>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function HelpDialog({ open, onOpenChange, db }) {
  const listNames = (ids, items) =>
    ids.map(id => items.find(c => c.id === id)?.name ?? id).join('、')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,640px)]">
        <DialogHeader>
          <DialogTitle>计算说明</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4 text-sm leading-7 text-[#455d70]">
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">怎样找到新角色</h3>
            <p>
              点击角色卡下方的「换人」，再选「新角色」，也可以搜索「冰神」找到安娜丝塔夏。
              当前全站使用 Genshin Axis。可在「手法对比」查看引擎版本和导出配置。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">如何找到站场角色</h3>
            <p>
              自动模式比较站场人选，按逐击记录调整挂元素、接球、技能顺序和切人时机。其他队友开局无法提供队伍护盾时，优先让达妮卡上盾。想让她站场输出，可在战斗设置中指定。
              Q 需要就绪才能施放，等待也占战斗时间。深度优化还会比较队友顺序、连段和技能取舍。所有候选沿用当前配装，按整场平均
              DPS 排名。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">配队机制</h3>
            <p>
              在顶栏下方的「队伍配置」中，可以直接查看各角色的初始面板、共鸣、月兆、魔导人数和元素匹配的月、星反应。模拟后显示入选手法的平均触发次数，技能直接造成的月、星伤害可在逐击详情查看。魔导课业、部分角色的星反应强化和旅行者剧情加成默认开启，可在对应角色的「配装」中关闭。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">试试只换圣遗物</h3>
            <p>
              选择「雷神绫人 · 常规」，计算后点队伍平均 DPS，选择「设为对照」，再选「雷神绫人 ·
              三精通」。后者只把雷电将军的沙、杯、冠改成精通主词条，并将冲突的精通副词条清零。看站场人选、超绽放次数和队伍总伤分别怎么变。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">核对输出时间轴</h3>
            <p>
              点击或拖动时间轴查看四人面板，按左右箭头逐帧对照。E 为元素战技，Q 为元素爆发，A
              为普通攻击。在「草行久超绽放」里点击「深林的记忆 4件」查看目标草抗，再点「摩耶之殿 ·
              精通分享」查看前台精通变化。点击命中记录可查看该击的实际计算。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">为什么还不能开 Q</h3>
            <p>
              「零能量开局」切换全队，战斗设置可逐人选择。打开「能量与爆发」查看首次满能、就绪和施放时间。点「Q
              判定」核对施放前的资源和冷却，再到「回能明细」看每批微粒由谁产生、谁在前台接球、实际回能和溢出量。双雷共鸣、西风武器和雷电将军的直接回能可按来源筛选。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">怎样判断谁打出了融化</h3>
            <p>
              选择「火神融化」，在「元素底与反应」中按目标查看。冰底上挂火，玛薇卡触发融化的基础倍率为
              2 倍。火底上挂冰，茜特菈莉触发的基础倍率为 1.5
              倍。反应后可能残留旧元素，也可能清空。逐击记录按结算顺序显示，时间轴色条显示帧末状态。附着冷却中的攻击仍能造成伤害。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">如何比较手法</h3>
            <p>
              先在「战斗设置」指定站场人，模拟后点击队伍平均 DPS 设为对照，再到「队伍配置」中切换手法。选择进阶会指定对应角色站场，切回常规时保留站场人。玛薇卡的双玛头按引擎能执行的重击、闪避和终结劈近似，计入冲刺碰撞。丝柯克可选「2A
              闪与重击收裂隙」或「5A 闪接 3A 重闪」。A、重、闪分别表示普攻、重击和闪避。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">怎样读结果</h3>
            <p>
              每次战斗都从当前设置的初始状态开始。DPS
              等于全队对所有敌人的总伤害除以模拟秒数。时间轴与逐击明细来自额外一轮独立样本。若结果接近，建议提高模拟次数、延长时间后再比较。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">计算边界</h3>
            <p>
              本版收录 {db.characters.length} 条角色记录（含不同旅行者形态）、
              {db.weapons.length} 把武器和 {db.sets.length}
              套圣遗物。引擎负责计算技能倍率、附着冷却、元素反应、伤害、产球和增益。默认配装仅作示例，允许试算假想词条，不校验实际强化次数或稀有度组合。
            </p>
            <p className="mt-2">
              目标按静止训练靶处理，模板只读取基础抗性。未模拟走位、打断、转阶段或全部怪物特性。部分角色使用通用手法，候选范围有限，最高均值不保证全局最优。
            </p>
          </section>
          <section>
            <h3 className="text-[15px] font-semibold text-foreground mb-1">数据与隐私</h3>
            <p>
              计算在本机完成，最近的配置自动保存。角色、技能、命座和装备图标使用仓库里的本地素材。角色和图标权利归原权利人。gcsim
              与 KQMSim 使用 AGPL-3.0 许可。
            </p>
          </section>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

const weaponTypeLabels = {
  sword: '单手剑',
  claymore: '双手剑',
  polearm: '长柄武器',
  bow: '弓',
  catalyst: '法器',
}
const moonsignIds = new Set(['flins', 'ineffa', 'aino', 'lauma', 'columbina', 'jahoda', 'illuga', 'zibai', 'linnea'])

export function CharacterPickerDialog({
  open,
  onOpenChange,
  team,
  slotIndex,
  db,
  roster = {},
  onPick,
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [weaponFilter, setWeaponFilter] = useState('')
  const [rarityFilter, setRarityFilter] = useState('')
  const [mechFilter, setMechFilter] = useState('')
  const [preferRoster, setPreferRoster] = useState(true)
  const inputRef = useRef(null)
  const gridRef = useRef(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setFilter('')
      setWeaponFilter('')
      setRarityFilter('')
      setMechFilter('')
      setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [open, slotIndex])

  const groupOf = id => (/^(aether|lumine)/.test(id) ? 'traveler' : id)
  const currentId = team[slotIndex]?.id
  const used = useMemo(
    () => team.map((b, j) => (j === slotIndex ? '' : groupOf(b.id))),
    [team, slotIndex]
  )

  const rosterCount = Object.keys(roster).length
  const filterTabs = useMemo(
    () =>
      Object.entries({
        '': '全部',
        ...(rosterCount ? { roster: `角色库 (${rosterCount})` } : {}),
        recent: '新角色',
        ...elementNames,
      }).filter(([k]) => k !== 'physical'),
    [rosterCount]
  )

  const list = useMemo(() => {
    const q = query.toLowerCase().replace(/\s+/g, '')
    const items = db.characters.filter(c => {
      if (filter === 'recent') {
        if (!recentCharacters.includes(c.id)) return false
      } else if (filter === 'roster') {
        if (!roster[c.id]) return false
      } else if (filter && c.element !== filter) {
        return false
      }
      if (weaponFilter && c.weaponType !== weaponFilter) return false
      if (rarityFilter && String(c.rarity) !== rarityFilter) return false
      if (mechFilter === 'moonsign' && !moonsignIds.has(c.id)) return false
      if (mechFilter === 'hexerei' && !switches(c.id).hexerei) return false
      if (mechFilter === 'stellar' && !enablesStellarConduct([c]) && !enablesStellarSwirl([c])) return false
      return (
        c.name.replaceAll(' ', '').includes(q) ||
        c.id.includes(q) ||
        aliases[c.id]?.includes(q)
      )
    })
    if (filter === 'recent') {
      items.sort((a, b) => recentCharacters.indexOf(a.id) - recentCharacters.indexOf(b.id))
    }
    return items
  }, [db.characters, filter, weaponFilter, rarityFilter, mechFilter, query, roster])

  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollTop = 0
  }, [filter, weaponFilter, rarityFilter, mechFilter, query])

  function chooseChar(c) {
    if (used.includes(groupOf(c.id))) return
    onOpenChange(false)
    if (c.id === currentId) return
    const saved = preferRoster && roster[c.id]?.build ? structuredClone(roster[c.id].build) : build(c, db)
    onPick(saved)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,720px)]">
        <DialogHeader>
          <DialogTitle>替换队员 · 第 {slotIndex + 1} 位</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-3 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              ref={inputRef}
              type="search"
              placeholder="搜索角色名、英文名或别称（如冰神）"
              aria-label="搜索角色名、英文名或别称"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  const avail = list.filter(c => !used.includes(groupOf(c.id)))
                  if (avail.length === 1) chooseChar(avail[0])
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  gridRef.current?.querySelector('button:not(:disabled)')?.focus()
                }
              }}
              className="flex-1 min-w-[200px]"
            />
            {rosterCount > 0 && (
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none whitespace-nowrap">
                <Checkbox checked={preferRoster} onCheckedChange={v => setPreferRoster(Boolean(v))} />
                优先用角色库配装
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {filterTabs.map(([k, n]) => {
              const active = filter === k
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(k)}
                  className={cn(
                    k,
                    'cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition-all duration-150',
                    active
                      ? 'bg-[var(--tone,var(--primary))] text-white shadow-xs'
                      : 'bg-muted text-[var(--tone,var(--foreground))] hover:bg-accent'
                  )}
                >
                  {n}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-28">
              <Select value={weaponFilter} onValueChange={setWeaponFilter}>
                <SelectTrigger size="sm" aria-label="按武器筛选" className="h-7 text-xs">
                  <SelectValue placeholder="全部武器" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部武器</SelectItem>
                  {Object.entries(weaponTypeLabels).map(([k, n]) => (
                    <SelectItem key={k} value={k}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-24">
              <Select value={rarityFilter} onValueChange={setRarityFilter}>
                <SelectTrigger size="sm" aria-label="按星级筛选" className="h-7 text-xs">
                  <SelectValue placeholder="全部星级" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部星级</SelectItem>
                  <SelectItem value="5">5 星</SelectItem>
                  <SelectItem value="4">4 星</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-28">
              <Select value={mechFilter} onValueChange={setMechFilter}>
                <SelectTrigger size="sm" aria-label="按机制筛选" className="h-7 text-xs">
                  <SelectValue placeholder="全部机制" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">全部机制</SelectItem>
                  <SelectItem value="stellar">星反应</SelectItem>
                  <SelectItem value="moonsign">月兆</SelectItem>
                  <SelectItem value="hexerei">魔导</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <span className="ml-auto text-xs text-muted-foreground">{list.length} 名角色</span>
          </div>
          <div
            ref={gridRef}
            className="grid h-[min(420px,48dvh)] grid-cols-4 content-start gap-2 overflow-y-auto pr-1 sm:grid-cols-6 thin-scrollbar"
          >
            {list.length ? (
              list.map(c => {
                const disabled = used.includes(groupOf(c.id))
                const isCurrent = currentId === c.id
                const hasSaved = Boolean(roster[c.id])
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={disabled}
                    aria-label={c.name}
                    onClick={() => chooseChar(c)}
                    className={cn(
                      'relative flex flex-col items-center gap-1 rounded-xl border border-transparent py-2 px-1 text-xs transition-all duration-150',
                      disabled
                        ? 'cursor-not-allowed opacity-40'
                        : 'cursor-pointer hover:border-primary/30 hover:bg-accent/50 active:scale-[0.97]',
                      isCurrent && 'border-primary/40 bg-accent font-medium text-primary'
                    )}
                  >
                    {hasSaved && (
                      <span
                        title="已在我的角色库中保存配装"
                        className="absolute top-1 right-1 rounded bg-primary/90 px-1 text-[9px] font-medium text-primary-foreground"
                      >
                        已存
                      </span>
                    )}
                    <Avatar char={c} lazy className="size-14 text-base" />
                    <span className="max-w-full truncate px-0.5">{c.name}</span>
                  </button>
                )
              })
            ) : (
              <p className="col-span-full py-12 text-center text-sm text-muted-foreground">
                未找到角色
              </p>
            )}
          </div>
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function parseBattleInt(raw: string | number): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isInteger(n) ? n : null
}

function parseBattleFinite(raw: string | number): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export function validateBattleSettings(form) {
  const errors: Record<string, string> = {}
  const resErrors: Record<string, string> = {}
  const keys = Object.keys(elementNames)

  const duration = parseBattleInt(form.duration)
  if (duration === null || duration < 20 || duration > 120) {
    errors.duration = '战斗时长应为 20 至 120 的整数'
  }
  const delay = parseBattleInt(form.delay)
  if (delay === null || delay < 1 || delay > 60) {
    errors.delay = '切人延迟应为 1 至 60 的整数'
  }
  const particleDelay = parseBattleInt(form.particleDelay)
  if (particleDelay === null || particleDelay < 1 || particleDelay > 180) {
    errors.particleDelay = '微粒飞行帧数应为 1 至 180 的整数'
  }
  const particles = parseBattleInt(form.particles)
  if (particles === null || particles < 0 || particles > 5000000) {
    errors.particles = '掉球间隔应为 0 至 5000000 的整数'
  }
  const enemyLvl = parseBattleInt(form.enemyLvl)
  if (enemyLvl === null || enemyLvl < 1 || enemyLvl > 200) {
    errors.enemyLvl = '敌人等级应为 1 至 200 的整数'
  }
  if (String(form.count) !== '1') {
    const spacing = parseBattleFinite(form.spacing)
    if (spacing === null || spacing < 1.5 || spacing > 12) {
      errors.spacing = '目标间距应在 1.5 至 12 米之间'
    }
  }
  for (const k of keys) {
    const r = parseBattleFinite(form.res?.[k])
    if (r === null || r < -100 || r > 300) {
      resErrors[k] = `${elementNames[k]}抗性应在 -100 至 300 之间`
    }
  }
  const firstError = Object.values(errors)[0] ?? Object.values(resErrors)[0] ?? ''
  return { errors, resErrors, firstError }
}

export function BattleSettingsDialog({ open, onOpenChange, state, db, onApply }) {
  const keys = Object.keys(elementNames)
  const [form, setForm] = useState(null)
  const [submitError, setSubmitError] = useState('')
  const formRef = useRef(null)

  useEffect(() => {
    if (!open || !state) return
    const e = state.enemy
    const starts = startFlags(state)
    const startMode = starts.every(Boolean) ? 'empty' : starts.some(Boolean) ? 'mixed' : 'full'
    const matchedEnemy = db.enemies.find(
      m => m.id === e.preset && keys.every(k => m.res[k] === e.res[k])
    )
    const enemyPreset =
      matchedEnemy?.id ?? (keys.every(k => e.res[k] === 10) ? 'default' : 'custom')

    setForm({
      driver: state.driver ?? '',
      iterations: String(state.iterations ?? 48),
      depth: state.deep ? 'deep' : 'quick',
      duration: String(state.duration ?? 60),
      delay: String(state.delay ?? 12),
      particleDelay: String(state.particleDelay ?? 100),
      energyMode: startMode,
      starts: starts.map(f => (f ? 'empty' : 'full')),
      particles: String(e.particles ?? 0),
      enemyPreset,
      count: String(e.count ?? 1),
      enemyLvl: String(e.level ?? 100),
      freeze: e.immune ? 'n' : 'y',
      spacing: String(e.spacing ?? 1.5),
      res: Object.fromEntries(keys.map(k => [k, String(e.res[k] ?? 10)])),
    })
    setSubmitError('')
  }, [open, state, db.enemies])

  if (!form) return null

  const validation = validateBattleSettings(form)
  const teamMembers = state.team.map(b => db.characters.find(c => c.id === b.id))

  function handleEnemyPreset(val) {
    if (val === 'custom') {
      setForm(f => ({ ...f, enemyPreset: 'custom' }))
      return
    }
    const m = db.enemies.find(x => x.id === val)
    setForm(f => ({
      ...f,
      enemyPreset: val,
      res: Object.fromEntries(keys.map(k => [k, String(m?.res[k] ?? 10)])),
    }))
  }

  function commitSettings(andRun) {
    if (validation.firstError) {
      setSubmitError(validation.firstError)
      return
    }
    setSubmitError('')
    const flags = form.starts.map((v, i) =>
      (form.energyMode === 'mixed' ? v : form.energyMode) === 'empty'
    )
    const countNum = Number(form.count)
    onApply(
      {
        driver: form.driver,
        deep: form.depth === 'deep',
        delay: Number(form.delay),
        particleDelay: Number(form.particleDelay),
        polestarMs: 4000,
        duration: Number(form.duration),
        iterations: Number(form.iterations),
        ...startSettings(state, flags),
        enemy: {
          level: Number(form.enemyLvl),
          count: countNum,
          spacing: countNum === 1 ? 1.5 : Number(form.spacing),
          immune: form.freeze === 'n',
          particles: Number(form.particles),
          preset: form.enemyPreset,
          res: Object.fromEntries(keys.map(k => [k, Number(form.res[k])])),
        },
      },
      andRun
    )
    onOpenChange(false)
  }

  function handleSubmit(e) {
    e.preventDefault()
    commitSettings(true)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,640px)]">
        <DialogHeader>
          <DialogTitle>战斗设置</DialogTitle>
        </DialogHeader>
        <form ref={formRef} noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>站场策略</Label>
                <Select
                  value={form.driver}
                  onValueChange={v => setForm(f => ({ ...f, driver: v }))}
                >
                  <SelectTrigger aria-label="站场策略">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">自动选择站场角色</SelectItem>
                    {teamMembers.map(c => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>每套手法模拟次数</Label>
                <Select
                  value={form.iterations}
                  onValueChange={v => setForm(f => ({ ...f, iterations: v }))}
                >
                  <SelectTrigger aria-label="每套手法模拟次数">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="16">16 次 · 快速</SelectItem>
                    <SelectItem value="48">48 次 · 标准</SelectItem>
                    <SelectItem value="128">128 次 · 精细</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>搜索范围</Label>
                <Select
                  value={form.depth}
                  onValueChange={v => setForm(f => ({ ...f, depth: v }))}
                >
                  <SelectTrigger aria-label="搜索范围">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quick">自动优化 · 反应与循环</SelectItem>
                    <SelectItem value="deep">深度优化 · 队友顺序与连段</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground sm:col-span-2">
                两种模式都保留当前配装和充能效率，按元素附着、反应归属和 Q
                就绪时机调整手法。深度优化还会比较队友顺序、连段长短和技能取舍。
                {teamMembers.some(c => c.id === 'danica') && !form.driver && '其他队友开局无法提供队伍护盾时，优先让达妮卡上盾。指定达妮卡站场可改用清扫者手法。'}
              </p>

              <div className="space-y-1.5">
                <Label htmlFor="bs-duration">战斗时长（20 – 120 秒）</Label>
                <Input
                  id="bs-duration"
                  type="number"
                  min={20}
                  max={120}
                  aria-invalid={Boolean(validation.errors.duration) || undefined}
                  value={form.duration}
                  onChange={e => {
                    setSubmitError('')
                    setForm(f => ({ ...f, duration: e.target.value }))
                  }}
                />
                {validation.errors.duration && (
                  <p className="text-[11px] leading-tight text-destructive">
                    {validation.errors.duration}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bs-delay">切人延迟（60 帧 = 1 秒）</Label>
                <Input
                  id="bs-delay"
                  type="number"
                  min={1}
                  max={60}
                  aria-invalid={Boolean(validation.errors.delay) || undefined}
                  value={form.delay}
                  onChange={e => {
                    setSubmitError('')
                    setForm(f => ({ ...f, delay: e.target.value }))
                  }}
                />
                {validation.errors.delay && (
                  <p className="text-[11px] leading-tight text-destructive">
                    {validation.errors.delay}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bs-pdelay">微粒飞行帧数（1–180）</Label>
                <Input
                  id="bs-pdelay"
                  type="number"
                  min={1}
                  max={180}
                  aria-invalid={Boolean(validation.errors.particleDelay) || undefined}
                  value={form.particleDelay}
                  onChange={e => {
                    setSubmitError('')
                    setForm(f => ({ ...f, particleDelay: e.target.value }))
                  }}
                />
                {validation.errors.particleDelay && (
                  <p className="text-[11px] leading-tight text-destructive">
                    {validation.errors.particleDelay}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label>起始能量</Label>
                <Select
                  value={form.energyMode}
                  onValueChange={v => setForm(f => ({ ...f, energyMode: v }))}
                >
                  <SelectTrigger aria-label="起始能量">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="full">满能量</SelectItem>
                    <SelectItem value="empty">从零开始</SelectItem>
                    <SelectItem value="mixed">逐人设置</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="bs-particles">每造成多少伤害掉 1 颗无色微粒</Label>
                <Input
                  id="bs-particles"
                  type="number"
                  min={0}
                  max={5000000}
                  aria-invalid={Boolean(validation.errors.particles) || undefined}
                  value={form.particles}
                  onChange={e => {
                    setSubmitError('')
                    setForm(f => ({ ...f, particles: e.target.value }))
                  }}
                />
                {validation.errors.particles && (
                  <p className="text-[11px] leading-tight text-destructive">
                    {validation.errors.particles}
                  </p>
                )}
              </div>
            </div>

            {form.energyMode === 'mixed' && (
              <div className="grid grid-cols-1 gap-3 rounded-xl bg-muted/70 p-3 sm:grid-cols-2">
                {teamMembers.map((c, i) => (
                  <div key={c.id} className="space-y-1.5">
                    <Label>
                      {c.name}
                      {c.id === 'mavuika'
                        ? ' · 战意'
                        : c.id === 'skirk'
                          ? ' · 蛇之狡谋'
                          : ''}
                    </Label>
                    <Select
                      value={form.starts[i]}
                      onValueChange={v =>
                        setForm(f => {
                          const next = [...f.starts]
                          next[i] = v
                          return { ...f, starts: next }
                        })
                      }
                    >
                      <SelectTrigger aria-label={`${c.name}起始资源`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="full">满资源</SelectItem>
                        <SelectItem value="empty">从零开始</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
              <p>
                微粒默认飞行 100 帧，按 60 帧每秒估算。影响采用角色飞行时间的技能、西风和双雷共鸣。接球时按前后台和当时的充能效率结算。敌人掉球与部分技能有独立延迟。
              </p>
              <p>
                玛薇卡使用战意，丝柯克使用蛇之狡谋。技能、装备直接回能按来源结算，不再乘受益者的充能效率。
              </p>
            </div>

            <div className="border-t border-border pt-3">
              <h3 className="mb-3 text-[15px] font-semibold text-foreground">敌人属性</h3>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>基础抗性模板</Label>
                  <Select value={form.enemyPreset} onValueChange={handleEnemyPreset}>
                    <SelectTrigger aria-label="基础抗性模板">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="custom">自定义</SelectItem>
                      <SelectItem value="default">标准训练靶</SelectItem>
                      {db.enemies.map(m => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label>目标数量</Label>
                  <Select
                    value={form.count}
                    onValueChange={v => setForm(f => ({ ...f, count: v }))}
                  >
                    <SelectTrigger aria-label="目标数量">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">单体</SelectItem>
                      <SelectItem value="2">双目标</SelectItem>
                      <SelectItem value="3">三目标</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bs-elvl">敌人等级</Label>
                  <Input
                    id="bs-elvl"
                    type="number"
                    min={1}
                    max={200}
                    aria-invalid={Boolean(validation.errors.enemyLvl) || undefined}
                    value={form.enemyLvl}
                    onChange={e => {
                      setSubmitError('')
                      setForm(f => ({ ...f, enemyLvl: e.target.value }))
                    }}
                  />
                  {validation.errors.enemyLvl && (
                    <p className="text-[11px] leading-tight text-destructive">
                      {validation.errors.enemyLvl}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label>冻结</Label>
                  <Select
                    value={form.freeze}
                    onValueChange={v => setForm(f => ({ ...f, freeze: v }))}
                  >
                    <SelectTrigger aria-label="冻结">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="y">可以冻结</SelectItem>
                      <SelectItem value="n">免疫冻结</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {form.count !== '1' && (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="bs-spacing">相邻目标间距（米）</Label>
                    <Input
                      id="bs-spacing"
                      type="number"
                      min={1.5}
                      max={12}
                      step="any"
                      aria-invalid={Boolean(validation.errors.spacing) || undefined}
                      value={form.spacing}
                      onChange={e => {
                        setSubmitError('')
                        setForm(f => ({ ...f, spacing: e.target.value }))
                      }}
                    />
                    {validation.errors.spacing && (
                      <p className="text-[11px] leading-tight text-destructive">
                        {validation.errors.spacing}
                      </p>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    默认间距 1.5 米。拉开双目标时分列角色左右，三目标以中间为主目标。间距也会影响攻击能否命中。
                  </p>
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {keys.map(k => (
                  <div key={k} className="space-y-1">
                    <Label htmlFor={`bs-res-${k}`}>{elementNames[k]}抗性 %</Label>
                    <Input
                      id={`bs-res-${k}`}
                      type="number"
                      min={-100}
                      max={300}
                      step="any"
                      aria-invalid={Boolean(validation.resErrors[k]) || undefined}
                      value={form.res[k]}
                      onChange={e => {
                        setSubmitError('')
                        setForm(f => ({
                          ...f,
                          enemyPreset: 'custom',
                          res: { ...f.res, [k]: e.target.value },
                        }))
                      }}
                    />
                    {validation.resErrors[k] && (
                      <p className="text-[11px] leading-tight text-destructive">
                        {validation.resErrors[k]}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                模板只填入基础抗性。目标原地不动，不主动攻击，防御区由敌我等级和减防等效果决定。掉球间隔填
                0 可关闭敌人掉球。多目标统计合计伤害。
              </p>
              {(submitError || validation.firstError) && (
                <p
                  role="alert"
                  className="mt-3 text-xs font-medium text-destructive"
                >
                  {submitError || validation.firstError}
                </p>
              )}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button variant="secondary" onClick={() => commitSettings(false)}>
              仅应用
            </Button>
            <Button type="submit">
              <Play className="size-3.5 fill-current" />
              应用并模拟
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
