/** Exact finite, weighted, zero-error observation design. Weights are declared, not estimated. */
export function compareExpectedInquiry({states, channels}) {
  const valid = x => typeof x === 'string' && x.length > 0;
  const integer = x => Number.isSafeInteger(x) && x >= 1 && x <= 1e6;
  if (!Array.isArray(states) || !states.length || states.length > 512 ||
      !Array.isArray(channels) || channels.length > 8 ||
      channels.some(c => !c || !valid(c.id) || !integer(c.cost)) ||
      new Set(channels.map(c => c.id)).size !== channels.length ||
      states.some(s => !s || !valid(s.id) || !valid(s.target) || !integer(s.weight) ||
        !s.values || channels.some(c => !Object.hasOwn(s.values,c.id) || !valid(s.values[c.id]))) ||
      new Set(states.map(s => s.id)).size !== states.length) throw Error('invalid finite model');
  const n=channels.length, full=(1<<n)-1, all=states.map((_,i)=>i);
  const mass = rows => rows.reduce((s,i)=>s+states[i].weight,0);
  const pure = rows => rows.every(i=>states[i].target===states[rows[0]].target);
  const partition = (rows, key) => {
    const groups=new Map();
    for(const i of rows){const k=key(i);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(i)}
    return groups;
  };
  const groupsAt = mask => partition(all,i=>JSON.stringify(channels.filter((_,j)=>mask&(1<<j)).map(c=>states[i].values[c.id])));
  for(const rows of groupsAt(full).values()) if(!pure(rows)) return {status:'IMPOSSIBLE_ON_ENUMERATED_DOMAIN',witness:[states[rows[0]].id,states[rows.find(i=>states[i].target!==states[rows[0]].target)].id]};
  // A fixed order may stop at a pure fiber, but may not skip the next test.
  const unresolved=Array.from({length:full+1},(_,mask)=>[...groupsAt(mask).values()].filter(g=>!pure(g)).reduce((s,g)=>s+mass(g),0));
  const fixedMemo=new Map();
  function fixed(mask){
    if(!unresolved[mask])return {numerator:0,order:[]};
    if(fixedMemo.has(mask))return fixedMemo.get(mask);
    let best=null;
    for(let j=0;j<n;j++)if(!(mask&(1<<j))){
      const tail=fixed(mask|(1<<j)),v=channels[j].cost*unresolved[mask]+tail.numerator;
      if(!best||v<best.numerator)best={numerator:v,order:[channels[j].id,...tail.order]};
    }
    fixedMemo.set(mask,best);return best;
  }
  const adaptiveMemo=new Map();
  function adaptive(rows){
    if(pure(rows))return {numerator:0,tree:{target:states[rows[0]].target}};
    // Previously read channels are constant on these rows; any splitting channel is unread.
    const key=rows.join(',');if(adaptiveMemo.has(key))return adaptiveMemo.get(key);
    let best=null;
    for(const c of channels){
      const parts=partition(rows,i=>states[i].values[c.id]);if(parts.size<2)continue;
      let v=c.cost*mass(rows);const branches=[];
      for(const [value,g] of parts){const next=adaptive(g);v+=next.numerator;branches.push([value,next.tree])}
      if(!best||v<best.numerator)best={numerator:v,tree:{channel:c.id,branches:Object.fromEntries(branches)}};
    }
    if(!best)throw Error('unresolved full signature');adaptiveMemo.set(key,best);return best;
  }
  const denominator=mass(all),f=fixed(0),a=adaptive(all);
  // Extend a terminal prefix to a full permutation without affecting cost.
  f.order=[...f.order,...channels.map(c=>c.id).filter(id=>!f.order.includes(id))];
  return {status:'POSSIBLE',denominator,fixed:{...f,expectedCost:f.numerator/denominator},adaptive:{...a,expectedCost:a.numerator/denominator},gap:a.numerator?f.numerator/a.numerator:null,authority:'DECLARED_FINITE_WEIGHTED_DOMAIN_ONLY'};
}
