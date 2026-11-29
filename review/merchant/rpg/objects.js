// Merchant Citadel Q2: quest-object rules (pure, shared by the browser world and the unit tests).
// An object's `uses` are tried in order; the first whose `when` holds runs: it records an inspect event, applies its effects (each once per save)
// and, with `gone`, removes the object for good (a flag, so it stays gone after a reload).
export const goneFlag = (id) => 'mc.flag.gone:' + id;
export const objectAvailable = (engine, id, def) => !engine.state.flags[goneFlag(id)] && (!def?.when || engine.cond(def.when));   // Q3-C: `when` = appears later (the sluice)
export function useObject(engine, def) {
  if (!objectAvailable(engine, def.id, def)) return null;
  const u = def.uses.find((x) => !x.when || engine.cond(x.when)); if (!u) return null;
  engine.emit('inspect', { target: def.id });
  const fx = [...(u.effects || [])]; if (u.gone) fx.push({ id: `${def.id}:gone`, do: 'setFlag', flag: goneFlag(def.id) });
  engine.apply(fx, def.id);
  return { title: def.name, text: u.text, gone: !!u.gone };
}
