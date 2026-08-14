export const BILLING_PLANS = Object.freeze({
  free: Object.freeze({ id: "free", name: "Free", productId: null, credits: 100, creditInterval: "daily", attachmentLimit: 5, teamLimit: 0, membersPerTeam: 0, betaModels: false, prioritySupport: false }),
  hustler: Object.freeze({ id: "hustler", name: "Hustler", productId: "pdt_0NkRn9CnXNfBxpxDccwWj", credits: 300, creditInterval: "daily", attachmentLimit: 5, teamLimit: 2, membersPerTeam: 10, betaModels: false, prioritySupport: false }),
  pro: Object.freeze({ id: "pro", name: "Pro", productId: "pdt_0NkS7mBTh4wRNppsp4xtB", credits: 10_000, creditInterval: "monthly", attachmentLimit: 10, teamLimit: 5, membersPerTeam: 20, betaModels: false, prioritySupport: false }),
  team: Object.freeze({ id: "team", name: "Team", productId: "pdt_0NkS8QGbxlH5otC5D6u6w", credits: 40_000, creditInterval: "monthly", attachmentLimit: 15, teamLimit: 10, membersPerTeam: null, betaModels: true, prioritySupport: false }),
  startup: Object.freeze({ id: "startup", name: "Startup", productId: "pdt_0NkS95h17g0752NqQfCJx", credits: 100_000, creditInterval: "monthly", attachmentLimit: 20, teamLimit: 20, membersPerTeam: null, betaModels: true, prioritySupport: true })
});

export const PAID_PLANS = Object.freeze(Object.values(BILLING_PLANS).filter((plan) => plan.productId));
export const planFromProduct = (productId) => PAID_PLANS.find((plan) => plan.productId === productId) || null;
export const publicPlan = ({ productId: _productId, ...plan }) => plan;
