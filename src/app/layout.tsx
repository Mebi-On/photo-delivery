import "./globals.css";
import { UpdateNotice } from "@/components/UpdateNotice";
import { Bounce } from "@/components/Bounce";
import { PendingUI } from "@/components/PendingUI";
import { themeScript } from "@/lib/theme";

export const metadata = { title: "Photo delivery" };
export const viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f7f7f8" }, { media: "(prefers-color-scheme: dark)", color: "#121214" }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript() }} />
      </head>
      <body>
        <Bounce>{children}</Bounce>
        <UpdateNotice />
        <PendingUI />
      </body>
    </html>
  );
}
