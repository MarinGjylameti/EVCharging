import Link from "next/link";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import styles from "./legal.module.css";

export default function LegalLayout({ children }: { children: ReactNode }) {
  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href="/" aria-label="GreenCharge, faqja kryesore"><Brand/></Link>
    </header>
    <article className={styles.article}>{children}</article>
  </main>;
}
