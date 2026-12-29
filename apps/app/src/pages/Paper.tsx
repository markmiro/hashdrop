import { type Node, walk } from "@hashdrop/core";
import { IconArrowLeft, IconPrinter } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { proofState, useDrop, useDrops } from "../lib/drops.ts";
import { formatSize, formatTime } from "../lib/format.ts";
import { href } from "../lib/router.ts";
import { prepare } from "../lib/share.ts";
import { Button, LinkButton, Mark, Notice } from "../ui/kit.tsx";

/** A one-page record to print or save as PDF: for a lab notebook, a lawyer, or a drawer. */
export function Paper({ root }: { root: string }) {
  const all = useDrops();
  const d = useDrop(root);
  const [link, setLink] = useState<string>();
  useEffect(() => { if (d) void prepare(d, { what: "proof" }).then((p) => setLink(p.link)); }, [d]);
  if (!all) return null;
  if (!d) return <Notice title="This drop isn't on this device" />;
  const p = proofState(d);
  const rows = d.receipt.tree ? [...walk(d.receipt.tree)].filter((v) => v.path && v.node.t !== "hidden") as { node: Exclude<Node, { t: "hidden" }>; path: string; depth: number }[] : [];
  // Dense codes don't scan from paper.
  const qr = link && link.length < 1800 ? renderSVG(link, { border: 0, ecc: "L" }) : null;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-2">
        <LinkButton kind="quiet" size="sm" icon={<IconArrowLeft size={16} />} href={href(`drop/${root}`)}>Back</LinkButton>
        <Button kind="main" size="sm" icon={<IconPrinter size={16} />} onClick={() => print()}>Print or save as PDF</Button>
      </div>
      {/* Paper is white, whatever the theme. */}
      <article className="rounded-xl border border-[#ccc] bg-[#fff] p-6 text-[14px] text-[#1b2329] [color-scheme:light] sm:p-10 print:rounded-none print:border-0 print:p-0">
        <header className="flex items-start gap-5">
          <Mark root={root} className="size-20" />
          <div className="min-w-0 grow">
            <h1 className="text-xl font-semibold [overflow-wrap:anywhere]">{d.title}</h1>
            <p className="mt-1">
              {p.s === "confirmed" ? <>The fingerprint below was recorded in {d.confirmed?.chainId ? "Ethereum (Base)" : "Bitcoin"} block {p.height.toLocaleString()}, {formatTime(p.time)}. The documents listed here existed by then.</>
                : <strong>Not proven yet. This record has no confirmed date. Print it again once it's confirmed.</strong>}
            </p>
          </div>
        </header>
        <h2 className="mt-7 mb-1 font-semibold">Fingerprint</h2>
        <p className="font-mono text-[13px] break-all">{root}</p>
        {d.receipt.prediction && <><h2 className="mt-6 mb-1 font-semibold">Prediction</h2><p className="whitespace-pre-wrap">{d.receipt.prediction.text}</p></>}
        {rows.length > 0 && <>
          <h2 className="mt-6 mb-1 font-semibold">Documents</h2>
          <table className="w-full table-fixed text-left">
            <thead className="sr-only"><tr><th>Name</th><th>SHA-256</th></tr></thead>
            <tbody>
              {rows.map(({ node, path, depth }) => (
                <tr key={path} className="border-t border-[#ddd] align-top break-inside-avoid">
                  <td className="w-2/5 py-1.5 pr-4 [overflow-wrap:anywhere]" style={{ paddingLeft: (depth - 1) * 14 }}>{node.name}{node.t === "folder" && "/"}{node.t === "file" && <> <span className="whitespace-nowrap text-[#556]">{formatSize(node.size)}</span></>}</td>
                  <td className="py-1.5 font-mono text-[11px] leading-4 break-all">{node.t === "file" ? node.hash : node.t === "drop" ? `Another drop: ${node.root}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>}
        <footer className="mt-8 flex gap-6 break-inside-avoid border-t border-[#ddd] pt-5">
          {qr && <div className="size-32 shrink-0" dangerouslySetInnerHTML={{ __html: qr }} />}
          <div className="grid content-start gap-2 text-[13px]">
            <p><strong>To check this,</strong> open the drop file in HashDrop. Without HashDrop, use the steps in the project's documentation: they need only SHA-256 and a standard OpenTimestamps client.</p>
            <p>This page is a summary. The proof is the drop file together with the original documents, so keep both. It shows the documents existed by the date above. It doesn't show who wrote them or that they are true.</p>
          </div>
        </footer>
      </article>
    </div>
  );
}
