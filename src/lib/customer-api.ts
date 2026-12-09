/**
 * Customer (storefront) API client. Thin typed wrappers over /api/v1/account/*
 * with transparent one-shot refresh on 401 (access token lives 15 min).
 */

import type { CustomerPublic } from "@/modules/customer-auth";
import type { CustomerAddress } from "@/modules/customers";
import type { Order } from "@/modules/orders";
import type { WalletTxn, WalletTxnType, WalletView } from "@/modules/wallets";

type Ok<T> = { ok: true; data: T };
type Err = { ok: false; message: string };

/** Payload accepted when creating/updating an address from the account UI. */
export interface AddressPayload {
  label?: string;
  name?: string;
  phone?: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode?: string;
  country?: string;
  isDefault?: boolean;
}

async function request<T>(
  url: string,
  init?: RequestInit,
  _retried = false,
): Promise<Ok<T> | Err> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });

    // Access token expired? Transparently refresh once, then retry.
    if (
      res.status === 401 &&
      !_retried &&
      !url.includes("/account/refresh") &&
      !url.includes("/account/login") &&
      !url.includes("/account/register")
    ) {
      const refreshed = await fetch("/api/v1/account/refresh", { method: "POST" });
      if (refreshed.ok) return request<T>(url, init, true);
    }

    const body = (await res.json()) as
      | { success: true; data: T }
      | { success: false; error: { message: string } };
    if (body.success) return { ok: true, data: body.data };
    return { ok: false, message: body.error.message };
  } catch {
    return { ok: false, message: "Network error. Please try again." };
  }
}

export interface PublicReviewView { id: string; authorName: string; rating: number; title?: string; body: string; verified: boolean; reply?: string; replyAt?: string; edited: boolean; createdAt: string }
export interface MyReviewView { id: string; rating: number; title?: string; body: string; status: "pending" | "approved" | "rejected"; reply?: string }
export interface ProductReviewsView {
  summary: { avg: number; count: number; dist: [number, number, number, number, number] };
  reviews: PublicReviewView[];
  nextBefore: string | null;
  me: { canReview: boolean; reason: "ok" | "not_bought" | "not_delivered" | null; mine: MyReviewView | null } | null;
}

export const customerApi = {
  reviews: {
    product: (productId: string, f: { before?: string; stars?: number; me?: boolean } = {}) =>
      request<ProductReviewsView>(`/api/v1/reviews/product/${encodeURIComponent(productId)}?${new URLSearchParams({ ...(f.before ? { before: f.before } : {}), ...(f.stars ? { stars: String(f.stars) } : {}), ...(f.me ? { me: "1" } : {}) }).toString()}`),
    save: (input: { productId: string; rating: number; title?: string; body: string }) => request<MyReviewView>("/api/v1/reviews", { method: "POST", body: JSON.stringify(input) }),
    remove: (productId: string) => request<{ ok: true }>(`/api/v1/reviews/product/${encodeURIComponent(productId)}`, { method: "DELETE" }),
  },
  register: (input: { name: string; email: string; password: string; phone?: string }) =>
    request<{ customer: CustomerPublic }>("/api/v1/account/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  login: (email: string, password: string) =>
    request<{ customer: CustomerPublic }>("/api/v1/account/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  logout: () => request<{ ok: boolean }>("/api/v1/account/logout", { method: "POST" }),

  me: () => request<{ customer: CustomerPublic }>("/api/v1/account/me"),

  deletion: {
    preview: () => request<{ walletPaise: number; blockers: { code: string; message: string; count: number }[] }>("/api/v1/account/delete"),
    remove: (input: { confirm: string; acceptWalletLoss?: boolean; reason?: string }) =>
      request<{ deleted: true }>("/api/v1/account/delete", { method: "POST", body: JSON.stringify(input) }),
  },

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>("/api/v1/account/change-password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  forgotPassword: (email: string) =>
    request<{ sent: boolean }>("/api/v1/account/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),

  resetPassword: (token: string, newPassword: string) =>
    request<{ ok: boolean }>("/api/v1/account/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    }),

  /* ───────── profile ───────── */
  updateProfile: (patch: { name?: string; phone?: string }) =>
    request<{ profile: { id: string; name: string; phone?: string } }>("/api/v1/account/profile", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  /* ───────── orders ───────── */
  orders: () => request<{ orders: Order[] }>("/api/v1/account/orders"),
  order: (id: string) => request<{ order: Order }>(`/api/v1/account/orders/${id}`),
  cancelOrder: (id: string) =>
    request<{ orderNumber: string; status: string; paymentStatus: string }>(
      `/api/v1/account/orders/${id}/cancel`,
      { method: "POST" },
    ),

  /* ───────── addresses ───────── */
  addresses: {
    list: () => request<{ addresses: CustomerAddress[] }>("/api/v1/account/addresses"),
    add: (payload: AddressPayload) =>
      request<{ addresses: CustomerAddress[] }>("/api/v1/account/addresses", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: AddressPayload) =>
      request<{ addresses: CustomerAddress[] }>(`/api/v1/account/addresses/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    setDefault: (id: string) =>
      request<{ addresses: CustomerAddress[] }>(`/api/v1/account/addresses/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "setDefault" }),
      }),
    remove: (id: string) =>
      request<{ addresses: CustomerAddress[] }>(`/api/v1/account/addresses/${id}`, {
        method: "DELETE",
      }),
  },

  /* ───────── wallet ───────── */
  wallet: {
    get: () => request<{ wallet: WalletView; txns: WalletTxn[]; nextCursor: string | null }>("/api/v1/account/wallet"),
    txns: (cursor?: string, type?: WalletTxnType) => {
      const q = new URLSearchParams();
      if (cursor) q.set("cursor", cursor);
      if (type) q.set("type", type);
      return request<{ items: WalletTxn[]; nextCursor: string | null }>(`/api/v1/account/wallet/txns?${q}`);
    },
    /** Server prices the recharge; returns the data to open Razorpay Checkout. */
    createRecharge: (input: { packAmount: number } | { customAmount: number }) =>
      request<{ rechargeId: string; amountPaise: number; bonusPaise: number; gstPaise: number; amount: number; currency: string; razorpayOrderId: string; keyId: string }>(
        "/api/v1/payments/razorpay/wallet",
        { method: "POST", body: JSON.stringify(input) },
      ),
    verify: (payload: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }) =>
      request<{ status: string; creditedPaise: number; balance: { cashPaise: number; promoPaise: number; totalPaise: number } }>(
        "/api/v1/payments/razorpay/wallet-verify",
        { method: "POST", body: JSON.stringify(payload) },
      ),
  },

  /* ───────── wishlist ───────── */
  wishlist: {
    list: () => request<{ wishlist: string[] }>("/api/v1/account/wishlist"),
    add: (productId: string) =>
      request<{ wishlist: string[] }>("/api/v1/account/wishlist", {
        method: "POST",
        body: JSON.stringify({ productId }),
      }),
    remove: (productId: string) =>
      request<{ wishlist: string[] }>("/api/v1/account/wishlist", {
        method: "DELETE",
        body: JSON.stringify({ productId }),
      }),
  },
};
