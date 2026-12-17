import type { Metadata } from "next";
import PageHeader from "@/components/ui/PageHeader";
import ApplicationsList from "@/components/admin/providers/ApplicationsList";
import PushNotifications from "@/components/app/PushNotifications";

/** Staff: provider applications, by where they stand. */
export const metadata: Metadata = {
  title: "Providers",
};

export default function AdminProvidersPage() {
  return (
    <div>
      <PageHeader
        eyebrow="Providers"
        lines={["Applications,", "and who is live."]}
        lede="Every provider who has applied, and where each application stands. Open one to check it and decide."
      />
      {/* Hidden by itself once this device has notifications on. */}
      <PushNotifications
        variant="prompt"
        className="mb-8"
        title="Know when an application arrives"
        body="Turn on notifications and this device will tell you when a provider sends an application, so nobody waits days for a first look."
      />
      <ApplicationsList />
    </div>
  );
}
