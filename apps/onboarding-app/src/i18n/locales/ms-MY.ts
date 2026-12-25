import type { Messages } from "../types";

const msMY: Messages = {
  app: {
    footer: {
      copyright: "© 2026 MakanMasak. Semua hak terpelihara.",
    },
    tagline: {
      platformHosted: "Dihoskan Platform",
    },
  },
  apply: {
    form: {
      businessName: {
        label: "Nama Restoran",
        placeholder: "cth. Dapur Diraja",
      },
      contactEmail: {
        label: "E-mel",
        placeholder: "your@email.com",
      },
      contactName: {
        label: "Nama Kenalan",
        placeholder: "nama awak",
      },
      contactPhone: {
        label: "telefon",
        placeholder: "+1-234-567-8900",
      },
      address: { label: "Alamat", placeholder: "cth. 1 Jalan Utama" },
      district: { label: "Daerah", placeholder: "cth. Daerah Tengah" },
      country: {
        label: "Negara",
        placeholder: "Pilih negara",
        options: { TW: "Taiwan", MY: "Malaysia" },
      },
      city: { label: "Bandar", placeholder: "Pilih bandar" },
      market: {
        label: "Pasar atau kawasan perniagaan",
        independent: "Saya kedai bebas di luar kawasan pasar",
        retry: "Cuba muatkan pasar lagi",
        fetchError: "Pasar untuk bandar ini tidak dapat dimuatkan. Cuba lagi.",
      },
      stallNumber: {
        label: "Nombor gerai (pilihan)",
        placeholder: "cth. A-12",
      },
      location: {
        failure:
          "Tidak dapat mendapatkan lokasi semasa anda. Semak kebenaran lokasi atau masukkan koordinat secara manual.",
        help: "Digunakan untuk penemuan pasar malam / daerah dan carian berdekatan. Gunakan koordinat etalase atau gerai sebenar.",
        label: "Lokasi Restoran",
        latitudePlaceholder: "Latitud, mis. 24.147736",
        locating: "Mengesan...",
        longitudePlaceholder: "Longitud, cth. 120.673648",
        unsupported:
          "Penyemak imbas ini tidak menyokong geolokasi. Masukkan koordinat secara manual.",
        useCurrent: "Gunakan Lokasi Semasa",
        manual: "Masukkan koordinat secara manual",
      },
      submit: "Hantar permohonan",
      subdomain: {
        available: "URL ini tersedia",
        emptyHint: "Biarkan kosong untuk menjana automatik",
        invalidFormat: "Hanya huruf kecil, nombor dan sempang dibenarkan",
        label: "URL yang dikehendaki (Pilihan)",
        placeholder: "restoran anda",
        suggestionsLabel: "Alternatif yang dicadangkan:",
        taken: "URL ini sudah diambil",
      },
      submitting: "Menyerahkan...",
    },
    title: "Borang Permohonan",
    submitErrors: {
      rateLimited:
        "Terlalu banyak penyerahan. Setiap rangkaian boleh menyerah 5 kali sejam (percubaan gagal turut dikira). Sila cuba selepas jam berikutnya, atau tukar ke data mudah alih.",
      validation:
        "Sesetengah maklumat tidak sah. Sila semak setiap ruangan dan serah semula.",
      cityNotInCountry:
        "Bandar yang dipilih bukan dalam negara ini. Sila pilih negara dan bandar semula.",
      marketNotInCity:
        "Pasar yang dipilih bukan dalam bandar ini. Sila pilih semula.",
      network: "Masalah sambungan. Sila semak rangkaian anda dan cuba lagi.",
    },
    toast: {
      submitFailureFallback: "Penyerahan gagal. Sila cuba lagi kemudian.",
      submitSuccess: "Permohonan diserahkan",
    },
    validation: {
      businessNameRequired: "Sila masukkan nama restoran",
      contactNameRequired: "Sila masukkan nama kenalan",
      emailInvalid: "Sila masukkan e-mel yang sah",
      emailRequired: "Sila masukkan e-mel",
      latitudeInvalid: "Latitud mestilah antara -90 dan 90",
      latitudeRequired: "Sila masukkan latitud restoran",
      longitudeInvalid: "Longitud mestilah antara -180 dan 180",
      longitudeRequired: "Sila masukkan longitud restoran",
      phoneRequired: "Sila masukkan nombor telefon",
      addressRequired: "Sila masukkan alamat",
      countryRequired: "Sila pilih negara",
      districtRequired: "Sila masukkan daerah",
      cityRequired: "Sila pilih bandar",
      subdomainInvalidFormat:
        "Hanya huruf kecil, nombor dan sempang dibenarkan",
      subdomainTaken: "URL ini sudah diambil",
      tooShort: "Mestilah sekurang-kurangnya 2 aksara",
      phoneInvalid: "Nombor telefon mestilah 8 hingga 20 aksara",
      subdomainTooShort: "Mestilah sekurang-kurangnya 3 aksara",
    },
    hint: "Semua ruangan wajib diisi kecuali yang ditanda pilihan.",
  },
  common: {
    back: "belakang",
    cancel: "Batal",
    loading: "Memuatkan...",
    submit: "Hantar",
    toast: {
      copiedToClipboard: "Disalin ke papan keratan",
    },
  },
  pageTitle: {
    home: "Mohon buka kedai",
    apply: "Borang permohonan",
    success: "Permohonan dihantar",
    findApplication: "Cari permohonan saya",
    status: "Status permohonan",
    default: "Permohonan Kedai MakanMasak",
  },

  home: {
    tour: {
      title: "Dari pesanan ke meja, sekali pandang",
      subtitle:
        "Ini ialah skrin sebenar sistem, dengan kedai dan pesanan contoh.",
      tryDemo: "Cuba restoran demo",
      tryDemoHint:
        "Buka di telefon anda, sama seperti pelanggan mengimbas kod. Tiada pesanan yang benar-benar dihantar.",
      steps: {
        order: {
          title: "Pelanggan imbas untuk memesan",
          description:
            "Pelanggan imbas kod QR di meja dan memesan daripada menu bergambar. Tiada aplikasi perlu dimuat turun.",
          alt: "Skrin pesanan pada telefon pelanggan",
        },
        kitchen: {
          title: "Dapur terima serta-merta",
          description:
            "Pesanan terus muncul pada tablet dapur, disusun mengikut menunggu, sedang dimasak dan siap.",
          alt: "Papan pesanan pada tablet dapur",
        },
        tracking: {
          title: "Pelanggan boleh ikuti kemajuan",
          description:
            "Setiap langkah dikemas kini pada telefon pelanggan, jadi tiada siapa perlu bertanya sama ada sudah siap.",
          alt: "Kemajuan pesanan pada telefon pelanggan",
        },
        dashboard: {
          title: "Pemilik nampak jualan",
          description:
            "Jualan hari ini, bilangan pesanan dan meja yang masih menunggu, semuanya dalam satu skrin.",
          alt: "Gambaran keseluruhan pemilik dalam papan pemuka",
        },
      },
    },
    cta: {
      button: "Mulakan Permohonan",
      subtitle:
        "Isi borang permohonan dan pasukan kami akan menghubungi anda selepas semakan.",
      title: "Bersedia untuk Bermula?",
    },
    features: {
      assisted: {
        description:
          "Pasukan kami menyemak permohonan anda, mengaktifkan akaun dan membimbing persediaan kedai",
        title: "Pengaktifan Berbantu",
      },
      hosted: {
        description:
          "Kami mengendalikan sistem untuk anda — tiada pelayan untuk dipasang atau diselenggara",
        title: "Dihoskan Platform",
      },
      secure: {
        description:
          "Dibina pada rangkaian kelebihan global Cloudflare dengan keselamatan gred perusahaan.",
        title: "Selamat & Boleh Dipercayai",
      },
    },
    hero: {
      ctaApply: "Mohon Sekarang",
      ctaTour: "Lihat cara ia berfungsi",
      subtitle:
        "Dihoskan Platform · Data Selamat · Disemak dan Diaktifkan oleh Pasukan Kami",
      titleLine1: "Bina Restoran Anda",
      titleLine2: "Sistem Pengurusan Berdedikasi",
    },
  },
  plans: {
    enterprise: "Perusahaan",
    professional: "Profesional",
    standard: "Standard",
    trial: "Percubaan percuma",
  },
  success: {
    button: {
      backHome: "Kembali ke Rumah",
      viewStatus: "Lihat Status Permohonan",
      goToAdmin: "Pergi ke Papan Pemuka Pentadbir",
    },
    statusLink: {
      savePrompt:
        "Simpan pautan ini. Ini satu-satunya cara untuk menyemak kemajuan permohonan anda.",
      copy: "Salin pautan status",
      emailed:
        "Kami telah menghantar pautan untuk menjejak permohonan anda ke e-mel anda. Jika ia tidak tiba dalam beberapa minit, semak folder spam.",
    },
    contact: {
      prompt: "Sebarang pertanyaan? Kenalan",
    },
    nextSteps: {
      deploy: {
        description:
          "Sistem khusus anda sedang digunakan, biasanya dalam masa beberapa minit. Butiran log masuk akan dihantar apabila sedia.",
        title: "Penerapan Sistem",
      },
      email: {
        description:
          "Selepas diluluskan, platform akan memberikan akaun pemilik dan pautan untuk menetapkan kata laluan. Gunakan pautan status untuk menjejak permohonan anda.",
        title: "Maklumat Log Masuk",
      },
      start: {
        description:
          "Sebaik sahaja anda menerima butiran log masuk anda, anda boleh segera mengakses papan pemuka pentadbir dan mula mengkonfigurasi restoran anda.",
        title: "Mulakan",
      },
      title: "Apa yang Berlaku Seterusnya?",
    },
    subtitleLine1: "Kami telah menerima permohonan restoran anda.",
    subtitleLine2:
      "Selepas semakan platform, kami akan mengaktifkan akaun dan sumber hosting anda.",
    summary: {
      copyApplicationId: "Salin ID permohonan",
      applicationId: "ID Permohonan",
      businessName: "Nama Restoran",
      contactEmail: "E-mel Hubungi",
      plan: "Rancangan Terpilih",
      tenantId: "ID penyewa",
      status: "Status Permohonan",
      pendingReview: "Menunggu Semakan Platform",
      title: "Ringkasan Permohonan",
    },
    title: "Permohonan Dihantar!",
  },
  findApplication: {
    linkLabel: "Tidak jumpa pautan status? Hantar semula",
    title: "Cari permohonan saya",
    subtitle:
      "Masukkan e-mel yang anda gunakan semasa memohon dan kami akan menghantar semula pautan status permohonan anda.",
    emailLabel: "E-mel hubungan",
    submit: "Hantar pautan status",
    submitting: "Menghantar...",
    sent: "Jika e-mel ini mempunyai permohonan, pautan statusnya akan tiba dalam beberapa minit. Pautan status sebelum ini tidak lagi berfungsi, jadi gunakan e-mel yang terbaharu. Kami menghantar paling banyak satu pautan bagi setiap permohonan setiap 15 minit.",
    invalidEmail: "Sila masukkan alamat e-mel yang sah",
    failed: "Kami tidak dapat menghantarnya sekarang. Sila cuba lagi kemudian.",
    backHome: "Kembali ke laman utama",
  },

  status: {
    title: "Status Permohonan",
    subtitle: "Semak status semakan terkini permohonan restoran anda.",
    loading: "Memuatkan status...",
    businessName: "Nama Restoran",
    currentStatus: "Status Semasa",
    rejectionReason: "Sebab Penolakan",
    completedHint:
      'Kedai anda telah diaktifkan. Tetapkan kata laluan dengan pautan yang dihantar ke e-mel anda (atau yang diberikan oleh pasukan platform), kemudian log masuk ke papan pemuka pentadbir. Pautan sah selama 24 jam; jika telah tamat tempoh, gunakan "Lupa kata laluan" di halaman log masuk.',
    lastUpdated: "Segarkan untuk menyemak kemas kini terkini.",
    refresh: "Segarkan Status",
    backHome: "Kembali ke Rumah",
    error: {
      missingLink: "Pautan status ini tidak lengkap.",
      invalidLink: "Pautan status ini tidak sah.",
      unavailable:
        "Kami tidak dapat memuatkan permohonan ini. Sila cuba lagi kemudian.",
    },
    labels: {
      pending: "Menunggu Semakan",
      submitted: "Menunggu Semakan",
      approved: "Diluluskan",
      provisioning: "Sedang Disediakan",
      completed: "Diaktifkan",
      rejected: "Tidak Diluluskan",
    },
    steps: {
      submitted: "Permohonan dihantar",
      review: "Semakan platform",
      activation: "Pengaktifan akaun",
    },
  },
};

export default msMY;
