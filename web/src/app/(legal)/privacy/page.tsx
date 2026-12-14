import type { Metadata } from "next";
import Link from "next/link";
import { legalSettings } from "../settings";
import styles from "../legal.module.css";

export const metadata: Metadata = { title: "Politika e privatësisë | GreenCharge" };
export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  const { operator, contactEmail, retention } = legalSettings();

  return <>
    <h1>Politika e privatësisë</h1>
    <p>Kjo politikë shpjegon si {operator}, operatori i GreenCharge, përdor të dhënat në aplikacion dhe në faqen web. Për pyetje rreth privatësisë, shkruaj në <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>

    <h2>Të dhënat që përdorim</h2>
    <ul>
      <li><strong>Llogaria dhe profili.</strong> Emri, emaili, numri i telefonit, gjuha dhe të dhënat e automjetit që shton përdoren për të krijuar dhe menaxhuar llogarinë. Fjalëkalimi ruhet në formë të hash-uar.</li>
      <li><strong>Karikimi.</strong> Të dhënat e pikës, të kartës së karikimit kur është e lidhur me llogarinë, koha, energjia dhe kostoja e sesionit përdoren për të menaxhuar karikimin dhe për të shfaqur historikun.</li>
      <li><strong>Njoftimet dhe diagnostika.</strong> Kur aktivizohen njoftimet, aplikacioni regjistron një token për dërgimin e tyre në pajisje. Regjistrat e shërbimit përdoren për diagnostikim, siguri dhe auditim.</li>
    </ul>

    <h2>Vendndodhja dhe harta</h2>
    <p>Me lejen tënde, aplikacioni lexon vendndodhjen një herë kur hap hartën për të treguar ku ndodhesh dhe pikat pranë teje. Aplikacioni e përdor këtë vendndodhje në pajisje. Kërkesat ndaj OpenStreetMap për pjesët e hartës tregojnë zonën që po shikon. Nëse hap udhëzimet e navigimit, hapet aplikacioni i hartave që ke zgjedhur.</p>

    <h2>Ofruesit e shërbimeve dhe siguria</h2>
    <p>GreenCharge përdor Google Cloud dhe Firebase për infrastrukturën e shërbimit dhe OpenStreetMap për hartën. Kur aktivizohen njoftimet në Android, Expo dhe Firebase Cloud Messaging ndihmojnë në dërgimin e tyre. Faqja dhe API-ja komunikojnë përmes HTTPS. Qasja te të dhënat e llogarisë dhe të administrimit kontrollohet sipas rolit.</p>

    <h2>Ruajtja dhe fshirja e të dhënave</h2>
    <p className={styles.retention}>{retention}</p>
    <p>Për të kërkuar fshirjen e llogarisë dhe të dhënave të lidhura me të, hap <Link href="/account-deletion">faqen e kërkesës për fshirje</Link>.</p>
  </>;
}
