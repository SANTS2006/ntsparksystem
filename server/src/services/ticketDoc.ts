import QRCode from "qrcode";
import PDFDocument from "pdfkit";
import { config } from "../config.js";
import type { Brand } from "./branding.js";

export type TicketView = { number: string; verifyToken: string; passenger: string; seatLabel: string | null; park: string; from: string; to: string; departsAt: Date; vehicle: string; fare: string; payment: string; reference: string };

// QR carries only an unguessable URL — no passenger data.
export const verifyUrl = (token: string) => `${config.APP_ORIGIN}/t/${token}`;

export async function ticketPdf(t: TicketView, brand?: { b: Brand; logo: Buffer | null }): Promise<Buffer> {
  const qr = await QRCode.toBuffer(verifyUrl(t.verifyToken), { margin: 1, width: 220 });
  const doc = new PDFDocument({ size: "A5", margin: 36 });
  const chunks: Buffer[] = [];
  doc.on("data", (c) => chunks.push(c));
  const done = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));
  const color = brand?.b.brandColor ?? "#1d4ed8";
  doc.rect(0, 0, doc.page.width, 8).fill(color); // brand band
  let y = 24;
  if (brand?.logo) { doc.image(brand.logo, 36, y, { fit: [120, 50] }); y += 56; }
  doc.fillColor(color).fontSize(18).text(t.park, 36, y).fontSize(11).fillColor("#555").text(brand?.b.tagline ?? "Travel ticket").moveDown();
  doc.fillColor("#000").fontSize(14).text(`${t.from}  →  ${t.to}`).moveDown(0.5);
  doc.fontSize(11);
  [["Ticket", t.number], ["Booking", t.reference], ["Passenger", t.passenger], ["Seat", t.seatLabel ?? "-"],
   ["Departure", t.departsAt.toUTCString()], ["Vehicle", t.vehicle], ["Fare", t.fare], ["Payment", t.payment]]
    .forEach(([k, v]) => doc.text(`${k}: ${v}`));
  doc.image(qr, { fit: [150, 150], align: "center" });
  const foot = [brand?.b.address, brand?.b.contactPhone, brand?.b.contactEmail].filter(Boolean).join("  ·  ");
  if (foot || brand?.b.receiptFooter) { doc.moveDown().fontSize(8).fillColor("#666"); if (foot) doc.text(foot, 36); if (brand?.b.receiptFooter) doc.text(brand.b.receiptFooter, 36); }
  doc.end();
  return done;
}
