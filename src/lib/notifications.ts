import { formatINR } from "@/lib/money";
import type { DeliveryOrder } from "@/types/domain";

export function describeOrderMilestone(order: DeliveryOrder): {
  title: string;
  body: string;
} {
  switch (order.status) {
    case "confirmed":
    case "packing":
      return {
        title: `Order ${order.orderNumber} is being packed`,
        body: `Your groceries (${order.items.length} item(s), ${formatINR(
          order.grandTotalPaise
        )}) are being packed at the store.`,
      };
    case "assigned":
    case "picked_up":
      return {
        title: `Delivery partner assigned for ${order.orderNumber}`,
        body: `${
          order.deliveryPersonName || "Our delivery partner"
        }${order.deliveryPersonPhone ? ` (${order.deliveryPersonPhone})` : ""}${
          order.vehicleNumber ? ` · ${order.vehicleNumber}` : ""
        } has been assigned to deliver your order.${
          order.paymentMethod === "prepaid_online"
            ? ` Delivery OTP: ${order.deliveryOtp}.`
            : ""
        }`,
      };
    case "out_for_delivery":
      return {
        title: order.arrivalNotifiedAt
          ? `Your delivery partner has arrived: ${order.orderNumber}`
          : `Out for delivery: ${order.orderNumber}`,
        body: order.arrivalNotifiedAt
          ? `${
              order.deliveryPersonName || "Your delivery partner"
            } has arrived at your delivery address. Please meet them to receive your order.${
              order.paymentMethod === "prepaid_online"
                ? ` Share 4-digit OTP ${order.deliveryOtp} at the doorstep.`
                : ""
            }`
          : `${
              order.deliveryPersonName || "Our rider"
            } is on the way to ${order.deliveryAddress}.${
              order.paymentMethod === "prepaid_online"
                ? ` Share 4-digit OTP ${order.deliveryOtp} at doorstep.`
                : ""
            }`,
      };
    case "delivered":
      return {
        title: `Delivered: ${order.orderNumber}`,
        body: `Your order of ${formatINR(
          order.grandTotalPaise
        )} has been delivered${
          order.paymentTransactionId ? ` (Txn: ${order.paymentTransactionId})` : ""
        }. Thank you for shopping with us!`,
      };
    case "cancelled":
    case "failed":
    case "rejected":
      return {
        title: `Order update for ${order.orderNumber}`,
        body: `Status: ${order.status.replace(/_/g, " ").toUpperCase()}${
          order.failureReason ? ` (${order.failureReason})` : ""
        }.`,
      };
    default:
      return {
        title: `Order ${order.orderNumber} confirmed`,
        body: `Total: ${formatINR(order.grandTotalPaise)}.${
          order.paymentMethod === "prepaid_online"
            ? ` Delivery OTP: ${order.deliveryOtp}.`
            : ""
        }`,
      };
  }
}

export function buildCustomerWhatsAppAlertUrl(
  order: DeliveryOrder,
  businessName = "Pavan Traders",
  branchName?: string
): string {
  const milestone = describeOrderMilestone(order);
  const lines = [
    `*${businessName}*${branchName ? ` (${branchName})` : ""}`,
    milestone.title,
    milestone.body,
    `Amount: ${formatINR(order.grandTotalPaise)} · ${
      order.paymentCollected ? "PAID" : order.paymentMethod.replace(/_/g, " ").toUpperCase()
    }`,
    order.status !== "delivered" && order.status !== "cancelled"
      && order.paymentMethod === "prepaid_online"
      ? `Delivery OTP: *${order.deliveryOtp}*`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const digits = order.customerPhone.replace(/\D/g, "");
  const phone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${phone}?text=${encodeURIComponent(lines)}`;
}
