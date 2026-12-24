import common from "@makanmasak/i18n/locales/zh-CN/common.json";
import customer from "@makanmasak/i18n/locales/zh-CN/customer.json";
export const waitingListZhCn = {
  orderAttempt: {
    earlierPlaced: "您之前的订单已成功提交。",
    earlierPlacedCartKept:
      "您之前的订单已成功提交。之后加点的餐品仍保留在购物车，请另外下单。",
    cancelPaidRequiresStaff: "此订单已付款，请联系店员取消。",
  },
  pwa: {
    installTitle: "安装 MakanMasak",
    installDescription: "从主屏幕快速打开菜单并追踪订单。",
    installAction: "安装 App",
  },
  customerNavigation: { vendors: "摊位", maps: "地图", flashlight: "闪光灯" },
  customizationLimits: {
    decrease: "减少",
    increase: "增加",
    maxSelections: "最多选 {count} 项",
  },
  waitingList: {
    minutesShort: "{minutes} 分",
    status: {
      waiting: "排队中",
      called: "已叫号",
      confirmed: "已确认到店",
      seated: "已入座",
      cancelled: "已取消",
      expired: "已超时",
      no_show: "未到店",
      unknown: "未知状态",
    },
    form: {
      name: "姓名",
      namePlaceholder: "请输入姓名",
      phone: "手机号",
      phonePlaceholder: "0912 345 678",
      partySize: "用餐人数",
      partySizeOption: "{size} 人",
      notes: "备注",
      notesPlaceholder: "可填写特殊需求",
    },
    join: {
      title: "加入排队",
      subtitle: "先取号，随时查看排队状态。",
      submit: "加入排队",
      lookup: "用手机查询号码",
      history: "查看历史记录",
      nowWaiting: "当前排队",
      estimatedWait: "预计等待",
    },
    history: {
      title: "排队历史记录",
      subtitle: "用手机号码查询近期排队记录。",
      submit: "载入历史记录",
      loading: "载入中...",
      empty: "找不到排队历史记录。",
      loadFailed: "无法载入排队历史记录。",
      partySummary: "{size} 人",
      openTicket: "查看号码",
    },
    ticket: {
      title: "我的排队号码",
      loading: "正在载入号码",
      queueNumber: "排队号码",
      partiesAhead: "前面组数",
      estimatedWait: "预计等待",
      confirmArrival: "确认到店",
      preOrder: "先点餐",
      cancel: "取消排队",
      cancelAnyway: "仍要取消排队",
      paidPreOrderNotice:
        "您预点的餐已付款。取消排队不会取消餐点，也不会自动退款，请联系店员处理。",
      rejoin: "重新取号",
      backHome: "返回首页",
    },
    errors: {
      invalidPhone: "请输入 09 开头的台湾手机号。",
      rateLimited: "此网络加入排队的次数过多，请稍后再试，或直接向店员登记。",
      joinFailed: "暂时无法加入排队，请稍后重试。",
      lookupFailed: "未找到该手机号的有效排队。",
      ticketLoadFailed: "无法载入排队号码。",
      cancelFailed: "无法取消排队。",
      confirmFailed: "无法确认到店。",
      estimateFailed: "无法更新预计等待时间。",
    },
  },
};

export default { ...common, ...customer, ...waitingListZhCn };
