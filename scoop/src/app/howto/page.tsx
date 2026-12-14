import Link from "next/link";

const TUTORIALS = [
  {
    href: "/howto/garnish",
    title: "Garnish Core PSBTs",
    summary:
      "Add a temporary OP_RETURN to unsigned Sparrow files so the same transaction cannot confirm on Knots while reduced-data rules hold, then sign.",
  },
];

export default function HowToPage() {
  return (
    <div className="guide">
      <header className="guide-hero">
        <p className="scoop-kicker">Guide</p>
        <h2>What to do · in order</h2>
        <p>
          Walkthroughs for work you do with Scoop on this machine. Scoop watches, catalogs, and
          prepares files. Signing and broadcasting stay in Sparrow, Shrike, and your node.
        </p>
      </header>
      <ol className="guide-timeline">
        {TUTORIALS.map((item, index) => (
          <li key={item.href}>
            <span>{index + 1}</span>
            <div>
              <Link href={item.href}>{item.title}</Link>
              <p>{item.summary}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
