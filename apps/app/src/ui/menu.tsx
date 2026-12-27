import { Menu } from "@base-ui/react/menu";
import type { ComponentProps } from "react";
import { cx } from "./kit.tsx";

export const MenuItem = ({ className, ...p }: ComponentProps<typeof Menu.Item>) => (
  <Menu.Item className={cx("flex h-9 cursor-default items-center gap-2 rounded-md px-2.5 text-sm outline-none select-none data-highlighted:huet-bg-10", className as string)} {...p} />
);
