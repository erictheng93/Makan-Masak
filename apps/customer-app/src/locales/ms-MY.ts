import common from "@makanmasak/i18n/locales/ms-MY/common.json";
import customer from "@makanmasak/i18n/locales/ms-MY/customer.json";
export const waitingListMsMy = {
  orderAttempt: {
    earlierPlaced: "Pesanan anda sebelum ini telah berjaya dihantar.",
    earlierPlacedCartKept:
      "Pesanan anda sebelum ini telah berjaya dihantar. Hidangan yang anda tambah kemudian masih dalam troli; sila pesan secara berasingan.",
    cancelPaidRequiresStaff:
      "Pesanan ini sudah dibayar. Sila minta kakitangan membatalkannya.",
  },
  pwa: {
    installTitle: "Pasang MakanMasak",
    installDescription: "Buka menu dan ikuti pesanan dari skrin utama anda.",
    installAction: "Pasang App",
  },
  customerNavigation: {
    vendors: "Gerai",
    maps: "Peta",
    flashlight: "Lampu suluh",
  },
  customizationLimits: {
    decrease: "Kurangkan",
    increase: "Tambah",
    maxSelections: "Pilih sehingga {count}",
  },
  waitingList: {
    minutesShort: "{minutes} min",
    status: {
      waiting: "Menunggu",
      called: "Dipanggil",
      confirmed: "Ketibaan disahkan",
      seated: "Sudah duduk",
      cancelled: "Dibatalkan",
      expired: "Tamat tempoh",
      no_show: "Tidak hadir",
      unknown: "Status tidak diketahui",
    },
    form: {
      name: "Nama",
      namePlaceholder: "Nama anda",
      phone: "Telefon",
      phonePlaceholder: "0912 345 678",
      partySize: "Bilangan tetamu",
      partySizeOption: "{size} orang",
      notes: "Catatan",
      notesPlaceholder: "Permintaan tambahan (pilihan)",
    },
    join: {
      title: "Sertai senarai menunggu",
      subtitle: "Ambil nombor dan jejaki status meja anda.",
      submit: "Sertai giliran",
      lookup: "Cari tiket saya",
      history: "Lihat sejarah",
      nowWaiting: "Sedang menunggu",
      estimatedWait: "Anggaran menunggu",
    },
    history: {
      title: "Sejarah giliran",
      subtitle: "Cari tiket giliran terkini dengan nombor telefon.",
      submit: "Muat sejarah",
      loading: "Memuatkan...",
      empty: "Tiada sejarah giliran dijumpai.",
      loadFailed: "Tidak dapat memuatkan sejarah giliran.",
      partySummary: "{size} tetamu",
      openTicket: "Buka tiket",
    },
    ticket: {
      title: "Tiket menunggu saya",
      loading: "Memuat tiket",
      queueNumber: "Nombor giliran",
      partiesAhead: "Kumpulan di hadapan",
      estimatedWait: "Anggaran menunggu",
      confirmArrival: "Sahkan ketibaan",
      preOrder: "Pesan awal",
      cancel: "Batal tiket",
      cancelAnyway: "Tetap batalkan",
      paidPreOrderNotice:
        "Pesanan awal anda sudah dibayar. Membatalkan tiket tidak membatalkan makanan dan wang tidak dipulangkan secara automatik. Sila hubungi staf.",
      rejoin: "Ambil nombor baru",
      backHome: "Kembali ke laman utama",
    },
    errors: {
      invalidPhone: "Masukkan nombor mudah alih Taiwan bermula dengan 09.",
      rateLimited:
        "Terlalu banyak permintaan senarai menunggu daripada sambungan ini. Cuba lagi nanti, atau minta staf daftarkan anda.",
      joinFailed: "Tidak dapat menyertai giliran. Sila cuba lagi.",
      lookupFailed: "Tiada tiket aktif dijumpai untuk nombor telefon ini.",
      ticketLoadFailed: "Tidak dapat memuat tiket ini.",
      cancelFailed: "Tidak dapat membatalkan tiket ini.",
      confirmFailed: "Tidak dapat mengesahkan ketibaan.",
      estimateFailed: "Tidak dapat mengemas kini anggaran masa menunggu.",
    },
  },
};

export default { ...common, ...customer, ...waitingListMsMy };
