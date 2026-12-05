import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDatabaseState } from "@/lib/server/repository";
import { HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { hasPermission } from "@/lib/rbac";
import { appendAudit } from "@/lib/server/store-engine";
import { deliveryOrderToInvoiceSale } from "@/lib/invoice";
import { sendInvoiceEmail } from "@/lib/server/email";

const emailInvoiceSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("sale"),
    saleId: z.string().min(1),
    toEmail: z.string().email("Valid email address required").optional(),
  }),
  z.object({
    type: z.literal("order"),
    orderId: z.string().min(1),
    toEmail: z.string().email("Valid email address required").optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = emailInvoiceSchema.parse(body);

    const dispatchInput = await mutateDatabaseState(async (state) => {
      const user = await getCurrentUserFromSession(state);
      if (!user || user.status !== "active") {
        throw new HttpError(401, "Authentication required");
      }

      const business = state.businesses.find((b) => b.id === user.businessId);
      if (!business) throw new HttpError(404, "Business not found");

      if (parsed.type === "sale") {
        if (!hasPermission(user.role, "pos:bill")) {
          throw new HttpError(403, "Not authorized to email POS invoices");
        }
        const sale = state.sales.find(
          (s) => s.id === parsed.saleId && s.businessId === user.businessId
        );
        if (!sale) throw new HttpError(404, "POS invoice not found");

        const customer = sale.customerId
          ? state.customers.find((c) => c.id === sale.customerId)
          : undefined;
        const toEmail = parsed.toEmail?.trim() || customer?.email;
        if (!toEmail) {
          throw new HttpError(400, "Customer email address is required");
        }

        const branch = state.stores.find((s) => s.id === sale.storeId);
        appendAudit(state, {
          businessId: user.businessId,
          storeId: sale.storeId,
          user,
          action: "INVOICE_EMAILED",
          entity: "sale",
          entityId: sale.id,
          details: `Emailed POS invoice ${sale.invoiceNumber} to ${toEmail}`,
        });

        return { toEmail, sale, business, branch };
      }

      // Online customer order invoice
      const order = state.deliveryOrders.find(
        (o) => o.id === parsed.orderId && o.businessId === user.businessId
      );
      if (!order) throw new HttpError(404, "Order not found");

      const canAccess =
        (user.role === "customer" && order.customerId === user.id) ||
        hasPermission(user.role, "pos:bill") ||
        hasPermission(user.role, "delivery:assign");
      if (!canAccess) {
        throw new HttpError(403, "Access denied to this order invoice");
      }

      const customerUser = state.users.find((u) => u.id === order.customerId);
      const toEmail = parsed.toEmail?.trim() || customerUser?.email || user.email;
      if (!toEmail) {
        throw new HttpError(400, "Customer email address is required");
      }

      const branch = state.stores.find((s) => s.id === order.storeId);
      const sale = deliveryOrderToInvoiceSale(order, business, state.products, branch);

      appendAudit(state, {
        businessId: user.businessId,
        storeId: order.storeId,
        user,
        action: "INVOICE_EMAILED",
        entity: "delivery_order",
        entityId: order.id,
        details: `Emailed online invoice ${order.orderNumber} to ${toEmail}`,
      });

      return { toEmail, sale, business, branch };
    });

    const result = await sendInvoiceEmail(dispatchInput);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
