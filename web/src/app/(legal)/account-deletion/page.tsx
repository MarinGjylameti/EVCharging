import type { Metadata } from "next";
import Link from "next/link";
import { DeleteAccountForm } from "@/features/account/delete-account-form";
import { LoginForm } from "@/features/auth/login-form";
import { currentUser } from "@/lib/backend";
import { privacyContact } from "../settings";
import styles from "../legal.module.css";

export const metadata: Metadata = { title: "Fshirja e llogarisë | GreenCharge" };
export const dynamic = "force-dynamic";

export default async function AccountDeletionPage() {
  const user = await currentUser().catch(() => null);
  const contactEmail = privacyContact();

  return <>
    <h1>Fshirja e llogarisë GreenCharge</h1>
    <p>Mund ta fshish llogarinë e drejtuesit dhe të dhënat e saj këtu, edhe nëse e ke çinstaluar aplikacionin. Përfundo çdo karikim aktiv përpara fshirjes.</p>
    {!user ? <><p>Hyr me llogarinë që dëshiron të fshish.</p><div className={styles.signIn}><LoginForm accountDeletion/></div></>
      : user.role === "DRIVER" ? <DeleteAccountForm language={user.language}/>
      : <p>Je identifikuar si administrator. <Link href="/dashboard/account">Hap llogarinë e administratorit</Link> për të dalë, pastaj hyr me llogarinë e drejtuesit.</p>}
    {contactEmail && <p>Për ndihmë me llogarinë ose të dhënat e tua, shkruaj në <a href={`mailto:${contactEmail}`}>{contactEmail}</a>. Shih edhe <Link href="/privacy">politikën e privatësisë</Link>.</p>}
  </>;
}
