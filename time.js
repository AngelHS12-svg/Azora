const formatters = new Map();
export function zonedParts(instant, timeZone = 'America/Mexico_City') {
  if (!formatters.has(timeZone)) { if (formatters.size >= 20) formatters.clear(); formatters.set(timeZone, new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })); }
  const parts = Object.fromEntries(formatters.get(timeZone).formatToParts(new Date(instant)).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
export function toInstant(date, time, timeZone = 'America/Mexico_City') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('La fecha o la hora no son válidas.');
  const desired = Date.parse(date + 'T' + time + ':00Z'); if (!Number.isFinite(desired)) throw new Error('La fecha no es válida.');
  let guess = desired;
  for (let i = 0; i < 4; i++) { const actual = zonedParts(guess, timeZone); const offset = Date.parse(actual.date + 'T' + actual.time + ':00Z') - desired; if (!offset) return new Date(guess).toISOString(); guess -= offset; }
  throw new Error('Esta hora no existe en la zona horaria de la consulta.');
}
export function addDays(date, days) { return new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10); }
