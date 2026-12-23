import common from "@makanmasak/i18n/locales/en-US/common.json";
import customer from "@makanmasak/i18n/locales/en-US/customer.json";
export const waitingListEn = {
  orderAttempt: {
    earlierPlaced: "Your earlier order went through.",
    earlierPlacedCartKept:
      "Your earlier order went through. The dishes you added since are still in your cart; please order them separately.",
    cancelPaidRequiresStaff:
      "This order is already paid. Please ask staff to cancel it.",
  },
  pwa: {
    installTitle: "Install MakanMasak",
    installDescription:
      "Open menus and follow your orders from your home screen.",
    installAction: "Install App",
  },
  customerNavigation: {
    vendors: "Vendors",
    maps: "Maps",
    flashlight: "Flashlight",
  },
  customizationLimits: {
    decrease: "Decrease",
    increase: "Increase",
    maxSelections: "Pick up to {count}",
  },
  waitingList: {
    minutesShort: "{minutes} min",
    status: {
      waiting: "Waiting",
      called: "Called",
      confirmed: "Arrival confirmed",
      seated: "Seated",
      cancelled: "Cancelled",
      expired: "Expired",
      no_show: "No show",
      unknown: "Unknown",
    },
    form: {
      name: "Name",
      namePlaceholder: "Your name",
      phone: "Phone",
      phonePlaceholder: "0912 345 678",
      partySize: "Party size",
      partySizeOption: "{size} guests",
      notes: "Notes",
      notesPlaceholder: "Optional requests",
    },
    join: {
      title: "Join wait list",
      subtitle: "Take a number and track your table status.",
      submit: "Join queue",
      lookup: "Look up my ticket",
      history: "View history",
      nowWaiting: "Now waiting",
      estimatedWait: "Estimated wait",
    },
    history: {
      title: "Waiting history",
      subtitle: "Look up recent waiting tickets by phone.",
      submit: "Load history",
      loading: "Loading...",
      empty: "No waiting history found.",
      loadFailed: "Unable to load waiting history.",
      partySummary: "{size} guests",
      openTicket: "Open ticket",
    },
    ticket: {
      title: "My waiting ticket",
      loading: "Loading ticket",
      queueNumber: "Queue number",
      partiesAhead: "Parties ahead",
      estimatedWait: "Estimated wait",
      confirmArrival: "Confirm arrival",
      preOrder: "Order ahead",
      cancel: "Cancel ticket",
      cancelAnyway: "Cancel anyway",
      paidPreOrderNotice:
        "You have already paid for your pre-order. Cancelling the ticket does not cancel the food or refund you. Please ask the staff.",
      rejoin: "Take a new number",
      backHome: "Back to home",
    },
    errors: {
      invalidPhone: "Enter a Taiwan mobile number starting with 09.",
      rateLimited:
        "Too many waiting list requests from this connection. Try again later, or ask the staff to add you.",
      joinFailed: "Unable to join the queue. Please try again.",
      lookupFailed: "No active ticket found for this phone number.",
      ticketLoadFailed: "Unable to load this ticket.",
      cancelFailed: "Unable to cancel this ticket.",
      confirmFailed: "Unable to confirm arrival.",
      estimateFailed: "Unable to refresh the wait estimate.",
    },
  },
};

export default { ...common, ...customer, ...waitingListEn };
