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
      addNotes: "Add a note",
    },
    join: {
      title: "Join wait list",
      subtitle: "Take a number and track your table status.",
      submit: "Take a number",
      lookup: "Already have a number? Look it up by phone",
      history: "My earlier numbers",
      nowWaiting: "Now waiting",
      estimatedWait: "Estimated wait",
      partiesWaiting: "{count} parties waiting",
      waitAbout: "About {minutes} min",
      submitting: "Taking a number...",
      pushUnavailable:
        "Push notifications are not available yet. Stay on this page or look up your number by phone.",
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
      emptyHint: "Numbers taken with this phone number appear here.",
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
      keep: "Keep my number",
      cancelAnyway: "Cancel anyway",
      paidPreOrderNotice:
        "You have already paid for your pre-order. Cancelling the ticket does not cancel the food or refund you. Please ask the staff.",
      rejoin: "Take a new number",
      backHome: "Back to home",
      aheadCount: "{count} parties ahead",
      nextUp: "You are next",
      smsHint:
        "When it is your turn we will text {phone}. This page also updates by itself.",
      calledTitle: "It is your turn",
      calledTable: "Go to table {table}",
      calledUntil: "Confirm your arrival by {time}",
      confirmedHint: "Arrival confirmed. Show your number to the staff.",
      cancelMessage:
        "Your number will be given up. To queue again you need a new one.",
      ended: {
        seated: "You have been seated. Enjoy your meal.",
        cancelled: "This number was cancelled. Take a new one to queue again.",
        expired:
          "The holding time passed, so this number has expired. Take a new one.",
        no_show:
          "You were not there when called, so this number is void. Take a new one.",
      },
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
      nameRequired: "Enter your name.",
      ticketLoadHint: "Check your connection and try again.",
      refreshFailed: "Cannot update right now. We will try again shortly.",
    },
  },
};

export default { ...common, ...customer, ...waitingListEn };
