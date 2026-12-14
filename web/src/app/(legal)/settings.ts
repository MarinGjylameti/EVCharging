import { notFound } from "next/navigation";

export function legalSettings() {
  const operator = process.env.EVCHARGING_PRIVACY_OPERATOR?.trim();
  const contactEmail = privacyContact();
  const retention = process.env.EVCHARGING_PRIVACY_RETENTION?.trim();
  if (!operator || !contactEmail || !retention) notFound();
  return { operator, contactEmail, retention };
}

export function privacyContact() {
  const email = process.env.EVCHARGING_PRIVACY_CONTACT_EMAIL?.trim();
  return email && /^[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}$/.test(email) ? email : null;
}
