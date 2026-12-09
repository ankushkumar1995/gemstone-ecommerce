import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/ui/container";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { DeleteAccount } from "@/components/account/delete-account";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: "Delete your account | AstroUnkle",
  description: "How to delete your AstroUnkle account and what data is deleted or kept.",
  alternates: { canonical: LEGAL.paths.deleteAccount },
};

export const dynamic = "force-dynamic";

export default function DeleteAccountPage() {
  return (
    <Container className="py-10 sm:py-14">
      <Breadcrumb items={[{ label: "Delete account" }]} className="mb-8" />
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-semibold text-foreground">Delete your AstroUnkle account</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          You can delete your account here or in the AstroUnkle app: open <b>Settings</b>, then <b>Delete account</b>. Deletion is immediate and cannot be undone.
        </p>

        <div className="mt-8"><DeleteAccount /></div>

        <section className="mt-10 grid gap-6 sm:grid-cols-2">
          <div>
            <h2 className="text-base font-semibold text-foreground">Deleted straight away</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
              <li>Name, mobile number, email and photo</li>
              <li>Addresses and wishlist</li>
              <li>Birth details and family profiles</li>
              <li>Saved readings, dream diary, AI questions</li>
              <li>Follows, reminders and notification settings</li>
              <li>Your name on chats, reviews and live comments</li>
            </ul>
          </div>
          <div>
            <h2 className="text-base font-semibold text-foreground">Kept without your name</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
              <li>Orders, invoices and payment records (8 years, tax law)</li>
              <li>Wallet and consultation billing history (8 years, tax law)</li>
              <li>Call recordings until their 30-day auto delete</li>
            </ul>
            <p className="mt-3 text-sm text-muted">Any wallet balance left is lost.</p>
          </div>
        </section>

        <p className="mt-10 text-sm text-muted">
          Questions: {LEGAL.supportEmail}. Read our <Link href={LEGAL.paths.privacy} className="underline">Privacy Policy</Link>.
        </p>
      </div>
    </Container>
  );
}
