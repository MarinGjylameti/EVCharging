import { toQR } from "toqr";
import { chargingLabel } from "../../../../shared/charging-qr";

function labelImage(value: string) {
  const cells = toQR(value, 0);
  const size = Math.sqrt(cells.length);
  let path = "";
  cells.forEach((dark, index) => {
    if (dark) path += `M${index % size} ${Math.floor(index / size)}h1v1h-1z`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="410" height="410" viewBox="-4 -4 ${size + 8} ${size + 8}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="${path}"/></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export function ConnectorLabels({ stationId, identity, connectors, sq }: {
  stationId: string; identity: string; connectors: number[]; sq: boolean;
}) {
  return <details>
    <summary>{sq ? "Etiketat QR për karikim" : "Charging QR labels"}</summary>
    <p>{sq ? "Vendose secilën etiketë te lidhësi me të njëjtin numër." : "Place each label on the matching connector."}</p>
    <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
      {connectors.map(number => {
        const title = `${identity} · ${sq ? "Lidhësi" : "Connector"} ${number}`;
        const image = labelImage(chargingLabel(stationId, number));
        return <a className="button-outline" key={number} href={image} download={`greencharge-${identity}-${number}.svg`}
          style={{ display: "grid", justifyItems: "center", height: "auto", padding: 12 }}>
          <strong>{title}</strong>
          <img src={image} alt={`QR · ${title}`} width={205} height={205}/>
          {sq ? "Shkarko QR" : "Download QR"}
        </a>;
      })}
    </div>
  </details>;
}
