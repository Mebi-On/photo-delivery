/** A label with a long form (laptop) and a short form (tablet); CSS picks one by screen width. */
export function Lbl({ long, short }: { long: string; short: string }) {
  return (<><span className="lbl-l">{long}</span><span className="lbl-s" aria-hidden>{short}</span></>);
}
