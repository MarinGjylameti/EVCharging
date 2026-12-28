// Printed labels are public. The API resolves the card from the authenticated session.
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export function chargingLabel(identity: string, connector: number) {
  // A UUID-shaped device identity needs an explicit marker to distinguish it from old station labels.
  return `greencharge:${uuid.test(identity) ? "device:" : ""}${identity}:${connector}`;
}

export function readChargingLabel(value: string) {
  const match = /^greencharge:(device:)?([a-z0-9_-]{2,40}):([1-9]\d{0,3})$/i.exec(value);
  if (!match || match[0] !== value) return null;
  const connector = Number(match[3]);
  return !match[1] && uuid.test(match[2])
    ? { kind: "station" as const, stationId: match[2].toLowerCase(), connector }
    : { kind: "device" as const, identity: match[2], connector };
}
