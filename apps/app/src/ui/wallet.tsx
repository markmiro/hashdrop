import { Menu } from "@base-ui/react/menu";
import { IconWallet } from "@tabler/icons-react";
import { useState } from "react";
import { account, connect, connectLocal, disconnect, wallets } from "../lib/chain.ts";
import { LOCAL, network } from "../lib/network.ts";
import { href } from "../lib/router.ts";
import { useStore } from "../lib/store.ts";
import { MenuItem } from "./menu.tsx";
import { Button, cx, Dialog, layer, Notice, toast } from "./kit.tsx";

export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function AccountButton({ className }: { className?: string }) {
  const me = useStore(account);
  const [open, setOpen] = useState(false);
  if (!me) return <><Button size="sm" className={className} icon={<IconWallet size={16} />} onClick={() => setOpen(true)}>Connect a wallet</Button><ConnectDialog open={open} onClose={() => setOpen(false)} /></>;
  return (
    <Menu.Root>
      <Menu.Trigger render={<Button size="sm" className={className} icon={<IconWallet size={16} />} />}><span className="font-mono">{shortAddress(me.address)}</span></Menu.Trigger>
      <Menu.Portal container={layer}>
        <Menu.Positioner align="end" sideOffset={6} className="z-40">
          <Menu.Popup className="pop min-w-52 rounded-lg border huet-bg-0 huet-border-20 p-1 shadow-lg outline-none">
            <p className="px-2.5 py-1.5 text-xs huet-text-60">{me.via}</p>
            <Menu.Item render={<a href={href(`record/${me.address}`)} />} className="flex h-9 items-center rounded-md px-2.5 text-sm outline-none data-highlighted:huet-bg-10">Your prediction record</Menu.Item>
            <MenuItem onClick={disconnect}>Disconnect</MenuItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function ConnectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const found = useStore(wallets);
  const item = "press flex min-h-12 w-full items-center gap-3 rounded-lg border huet-border-20 px-3.5 text-left hover:huet-bg-5";
  const run = (f: () => Promise<void>) => () => void f().then(onClose).catch((e: Error) => toast(/reject|denied/i.test(e.message) ? "You cancelled it in your wallet" : e.message, { tone: "bad" }));
  return (
    <Dialog open={open} onClose={onClose} title="Connect a wallet">
      <div className="grid gap-2">
        {found.map((w) => (
          <button key={w.info.rdns} type="button" className={item} onClick={run(() => connect(w))}>
            {w.info.icon ? <img src={w.info.icon} alt="" className="size-6 rounded" /> : <IconWallet size={22} />}{w.info.name}
          </button>
        ))}
        {network?.chainId === LOCAL && [0, 1, 2, 3, 4].map((i) => (
          <button key={i} type="button" className={cx(item, "huet-text-80")} onClick={run(() => connectLocal(i))}><IconWallet size={22} stroke={1.6} />Test account {i + 1}</button>
        ))}
        {!found.length && network?.chainId !== LOCAL && (
          <Notice title="No wallet found">{location.protocol === "file:" ? "Wallet extensions don't run on pages opened from a file unless you allow it in the browser's extension settings. Or open HashDrop from IPFS." : "Predictions and certificates need an Ethereum wallet in this browser, such as Rabby or MetaMask. Everything else works without one."}</Notice>
        )}
      </div>
    </Dialog>
  );
}
