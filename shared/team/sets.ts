// gcsim v2.52.1 explicitly skips these wearer-resistance effects. The
// remaining bonuses can be distinguished using the engine's opening snapshot.
export function effectStage(set, count, sources) {
  if ((count === 2 && ['lavawalker', 'thundersoother'].includes(set.id)) || (count === 4 && set.id === 'defenderswill'))
    return '暂未模拟'
  if (!sources) return ''
  return sources.some((s) => s.label === set.name + ' · ' + count + '件套') ? '已计入面板' : '战斗结算'
}
