// Stripe integration removed — all features are available to all users
export async function getUncachableStripeClient(): Promise<never> {
  throw new Error("Stripe integration has been removed");
}

export async function getStripeSync(): Promise<never> {
  throw new Error("Stripe integration has been removed");
}
