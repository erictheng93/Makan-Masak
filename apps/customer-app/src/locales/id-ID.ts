import common from "@makanmasak/i18n/locales/id-ID/common.json";
import customer from "@makanmasak/i18n/locales/id-ID/customer.json";
export const waitingListIdId = {
  orderAttempt: {
    earlierPlaced: "Pesanan Anda sebelumnya sudah berhasil dikirim.",
    earlierPlacedCartKept:
      "Pesanan Anda sebelumnya sudah berhasil dikirim. Hidangan yang Anda tambahkan setelahnya masih ada di keranjang; silakan pesan secara terpisah.",
    cancelPaidRequiresStaff:
      "Pesanan ini sudah dibayar. Silakan minta staf untuk membatalkannya.",
  },
  pwa: {
    installTitle: "Pasang MakanMasak",
    installDescription: "Buka menu dan pantau pesanan dari layar utama.",
    installAction: "Pasang App",
  },
  customerNavigation: { vendors: "Gerai", maps: "Peta", flashlight: "Senter" },
  customizationLimits: {
    decrease: "Kurangi",
    increase: "Tambah",
    maxSelections: "Pilih maksimal {count}",
  },
  waitingList: {
    minutesShort: "{minutes} mnt",
    status: {
      waiting: "Menunggu",
      called: "Dipanggil",
      confirmed: "Kedatangan dikonfirmasi",
      seated: "Sudah duduk",
      cancelled: "Dibatalkan",
      expired: "Kedaluwarsa",
      no_show: "Tidak datang",
      unknown: "Status tidak diketahui",
    },
    form: {
      name: "Nama",
      namePlaceholder: "Nama Anda",
      phone: "Telepon",
      phonePlaceholder: "0912 345 678",
      partySize: "Jumlah orang",
      partySizeOption: "{size} orang",
      notes: "Catatan",
      notesPlaceholder: "Permintaan tambahan (opsional)",
    },
    join: {
      title: "Gabung daftar tunggu",
      subtitle: "Ambil nomor dan pantau status meja Anda.",
      submit: "Gabung antrian",
      lookup: "Cari tiket saya",
      history: "Lihat riwayat",
      nowWaiting: "Sedang menunggu",
      estimatedWait: "Perkiraan tunggu",
    },
    history: {
      title: "Riwayat antrian",
      subtitle: "Cari tiket antrian terbaru dengan nomor telepon.",
      submit: "Muat riwayat",
      loading: "Memuat...",
      empty: "Riwayat antrian tidak ditemukan.",
      loadFailed: "Tidak dapat memuat riwayat antrian.",
      partySummary: "{size} tamu",
      openTicket: "Buka tiket",
    },
    ticket: {
      title: "Tiket tunggu saya",
      loading: "Memuat tiket",
      queueNumber: "Nomor antrian",
      partiesAhead: "Kelompok di depan",
      estimatedWait: "Perkiraan tunggu",
      confirmArrival: "Konfirmasi kedatangan",
      preOrder: "Pesan lebih dulu",
      cancel: "Batalkan tiket",
      cancelAnyway: "Tetap batalkan",
      paidPreOrderNotice:
        "Pesanan awalmu sudah dibayar. Membatalkan tiket tidak membatalkan makanan dan uang tidak otomatis dikembalikan. Hubungi staf.",
      rejoin: "Ambil nomor baru",
      backHome: "Kembali ke beranda",
    },
    errors: {
      invalidPhone: "Masukkan nomor ponsel Taiwan yang diawali 09.",
      rateLimited:
        "Terlalu banyak permintaan antrean dari koneksi ini. Coba lagi nanti, atau minta staf mendaftarkanmu.",
      joinFailed: "Tidak dapat bergabung dalam antrian. Coba lagi.",
      lookupFailed: "Tidak ada tiket aktif untuk nomor telepon ini.",
      ticketLoadFailed: "Tidak dapat memuat tiket ini.",
      cancelFailed: "Tidak dapat membatalkan tiket ini.",
      confirmFailed: "Tidak dapat mengonfirmasi kedatangan.",
      estimateFailed: "Tidak dapat memperbarui estimasi waktu tunggu.",
    },
  },
};

export default { ...common, ...customer, ...waitingListIdId };
