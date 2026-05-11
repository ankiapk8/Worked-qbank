export interface SubscriptionStatus {
  isPro: boolean;
  subscription: null;
  reason?: string;
}

export function useSubscription() {
  return {
    isPro: true,
    subscription: null,
    isLoading: false,
    refetch: () => {},
  };
}

export async function fetchProducts() {
  return [];
}

export async function startCheckout(_priceId: string): Promise<string | null> {
  return null;
}

export async function openBillingPortal(): Promise<string | null> {
  return null;
}
