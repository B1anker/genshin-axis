import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const spring={id:'torrentsofspring',name:'春潮',weaponType:'claymore',rarity:5}

export function patchSpring(overlay,replace,root){
  const path='internal/weapons/claymore/'+spring.id
  replace[join(root,path,'spring.go')]=fileURLToPath(new URL('spring.go',import.meta.url))
  overlay('pkg/simulation/imports.weapon.dm.go',[
    ['import (','import (\n\t_ "github.com/genshinsim/gcsim/'+path+'"']
  ])
  overlay('pkg/core/keys/weapon.dm.go',[
    ['\tInvalidWeapon ', '\tTorrentsOfSpring\n\tInvalidWeapon '],
    ['\t"invalidweapon",','\t"'+spring.id+'",\n\t"invalidweapon",'],
    ['\tInvalidWeapon,','\tTorrentsOfSpring,\n\tInvalidWeapon,']
  ])
  const shortcut='var WeaponNameToKey = map[string]keys.Weapon{'
  overlay('pkg/shortcut/weapon.dm.go',[
    [shortcut,shortcut+'\n\t"'+spring.id+'": keys.TorrentsOfSpring,']
  ])
}
