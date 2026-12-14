import type { ReactNode } from "react";
import Link from "next/link";
import { Brand, BrandMark } from "@/components/brand";

export function AuthPage({ children }: { children: ReactNode }) {
  return <main className="auth-page">
    <section className="brand-panel" aria-label="greencharge">
      <Brand light/>
      <div className="hero-copy"><span className="eyebrow">NJË RRJET. NJË PAMJE E QARTË.</span><h2>Energjia që<br/>na çon <em>përpara.</em></h2><p>Një hapësirë për pikat e karikimit,<br/>njerëzit dhe çdo lidhje mes tyre.</p></div>
      <div className="network-art" aria-hidden="true">
        <div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit orbit-three"/>
        <div className="network-core"><BrandMark/></div>
        <i className="network-node node-one"/><i className="network-node node-two"/><i className="network-node node-three"/>
      </div>
      <footer className="brand-footer"><span>greencharge</span><span>Designed to keep you moving ↗</span></footer>
    </section>
    <section className="login-panel"><div className="mobile-brand"><Brand/></div>{children}<footer className="login-footer">greencharge <span>Menaxhim i karikimit elektrik · <Link href="/account-deletion">Fshirja e llogarisë</Link></span></footer></section>
  </main>;
}
