import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import styles from "./PixelButton.module.css";

// The yellow pixel button from the Figma (START on Home). The art is drawn as a nine-slice, so
// its outline, highlight and shadow stay the same thickness at any size.
//   <PixelButton href="/world" size="lg">START</PixelButton>
//   <PixelButton onClick={…}>PLAY</PixelButton>

type Size = "lg" | "md" | "sm";

type Shared = {
  size?: Size;
  className?: string;
  children: ReactNode;
};

type AsLink = Shared & Omit<ComponentProps<typeof Link>, keyof Shared>;
type AsButton = Shared & Omit<ComponentProps<"button">, keyof Shared> & { href?: never };

export type PixelButtonProps = AsLink | AsButton;

export default function PixelButton(props: PixelButtonProps) {
  const { size = "md", className, children, ...rest } = props;
  const classes = [styles.button, styles[size], className].filter(Boolean).join(" ");
  const label = <span className={styles.label}>{children}</span>;

  if ("href" in rest && rest.href !== undefined) {
    return (
      <Link className={classes} {...(rest as Omit<AsLink, keyof Shared>)}>
        {label}
      </Link>
    );
  }
  const buttonProps = rest as Omit<AsButton, keyof Shared>;
  return (
    <button type="button" className={classes} {...buttonProps}>
      {label}
    </button>
  );
}
