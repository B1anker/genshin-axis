import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import catalog from '../public/catalog.json' with { type: 'json' }
import { parseImport } from '../shared/team/importer.ts'
import { applyTeamTier, packSubstatRolls, suggestedRollsForChar, teamTierPresets } from '../shared/team/quick-build.ts'
import { initial } from '../shared/team/settings.ts'
import { BuildEditorModes } from '../ui/src/components/calculator/CharacterEditDialog.tsx'
import { TeamTierPreview } from '../ui/src/components/calculator/TeamToolbar.tsx'
import {
  describeDraftChanges,
  makeSlotDraft,
  matchingBuildSource,
  resolveTeamDraft,
  validateSlotDraft,
} from '../ui/src/components/calculator/member-draft.ts'

test('the build editor gives direct access to estimates and exact pieces without submitting the form', () => {
  const html = renderToStaticMarkup(createElement(BuildEditorModes, { mode: 'quick', onChange() {} }))
  assert.match(html, /角色与武器/)
  assert.match(html, /aria-pressed="true"[^>]*>[^]*?按练度估算/)
  assert.match(html, /逐件编辑/)
  assert.equal(html.match(/type="button"/g)?.length, 3)
  assert.equal(html.match(/aria-pressed="true"/g)?.length, 1)
})

test('an import source applies only to the exact roster build, including artifact substats', () => {
  const parsed = parseImport({ characters: [{ key: 'Bennett' }] }, catalog)
  const { id, build } = parsed.characters[0]
  const roster = { [id]: { source: parsed.label, build } }
  const member = structuredClone(build)
  assert.equal(matchingBuildSource(member, roster), 'GOOD JSON')
  member.pieces[0].subs[0][1] += 1
  assert.equal(matchingBuildSource(member, roster), '')
  assert.equal(matchingBuildSource(build, {}), '')
  assert.equal(matchingBuildSource(build, { [id]: { source: {}, build } }), '')
})

test('the edit summary excludes normalized defaults and records an estimated artifact change only on this team', () => {
  const { team } = initial(catalog, '冰神双冰双雷')
  const member = team[0]
  const slots = team.map((m) => makeSlotDraft(m, m.id))
  const { draft } = slots[0]
  draft.cons = '2'
  const next = resolveTeamDraft(team, slots, catalog)
  assert.deepEqual(describeDraftChanges(member, next.team[0], catalog, 'zh-CN'), ['命座 0 → 2'])
  const mains = draft.pieces.map((piece) => piece.main)
  const character = catalog.characters.find((c) => c.id === member.id)
  const rolls = suggestedRollsForChar(character, mains, 30, catalog)
  draft.pieces = packSubstatRolls(mains, rolls).pieces
  const trial = resolveTeamDraft(team, slots, catalog)
  assert.deepEqual(trial.rosterBuilds, [])
  assert.deepEqual(trial.team[0].sets, member.sets)
  assert.equal(trial.team[0].weapon, member.weapon)
  assert.deepEqual(
    trial.team[0].pieces.map((piece) => piece.main),
    mains,
  )
  assert.deepEqual(describeDraftChanges(member, trial.team[0], catalog, 'zh-CN'), ['命座 0 → 2', '圣遗物 5 件'])
  assert.deepEqual(describeDraftChanges(member, member, catalog), [])
})

test('the first error directs the editor to character fields before artifact fields', () => {
  const [member] = initial(catalog, '雷神国家队').team
  const slot = makeSlotDraft(member, member.id)
  const character = catalog.characters.find((c) => c.id === member.id)
  const weapon = catalog.weapons.find((w) => w.id === member.weapon)
  slot.draft.pieces[0].value = -1
  slot.draft.level = '93'
  assert.equal(validateSlotDraft(slot, character, weapon).hasCharacterError, true)
  slot.draft.level = '90'
  const validation = validateSlotDraft(slot, character, weapon)
  assert.equal(validation.hasCharacterError, false)
  assert.ok(validation.pieceMainErrors.has(0))
})

test('each team tier previews the applied stats and the equipment retained before confirmation', () => {
  const { team } = initial(catalog, '雷神国家队')
  const original = structuredClone(team)
  for (const tier of teamTierPresets) {
    const html = renderToStaticMarkup(createElement(TeamTierPreview, { tier, onApply() {}, onCancel() {} }))
    assert.deepEqual(team, original)
    const applied = applyTeamTier(team, tier.id, catalog)
    for (const [i, member] of applied.entries()) {
      assert.ok(html.includes(`${member.level} 级 · ${member.cons} 命 · 天赋 ${member.talents.join('/')}`))
      assert.equal(member.weapon, original[i].weapon)
      assert.deepEqual(member.sets, original[i].sets)
      assert.deepEqual(
        member.pieces.map((p) => p.main),
        original[i].pieces.map((p) => p.main),
      )
    }
    assert.ok(html.includes(`${tier.rolls} 条有效词条`))
    assert.match(html, /保留武器、套装和主词条类型[^]*可撤销[^]*取消[^]*应用到全队/)
    assert.doesNotMatch(html, /埃洛伊/)
    const withAloy = renderToStaticMarkup(
      createElement(TeamTierPreview, { tier, hasAloy: true, onApply() {}, onCancel() {} }),
    )
    assert.equal(withAloy.includes('埃洛伊保持 0 命'), tier.cons > 0)
  }
})
