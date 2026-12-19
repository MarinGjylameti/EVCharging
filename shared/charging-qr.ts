// Printed labels are public. The API resolves the card from the authenticated session.
export function chargingLabel(stationId: string, connector: number) {
  return `greencharge:${stationId}:${connector}`;
}

export function readChargingLabel(value: string) {
  const match = /^greencharge:([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):([1-9]\d{0,3})$/i.exec(value);
  return match ? { stationId: match[1].toLowerCase(), connector: Number(match[2]) } : null;
}
