// Türkçe'de sık kullanılan 200 kelime (hepsi küçük harf, tekrarsız)
const WORDS = (
  'bir ve bu için çok ama daha var gibi ben sen biz siz her olarak kadar sonra önce yok evet hayır ' +
  'iyi kötü büyük küçük yeni eski güzel zaman gün yıl ay hafta saat dakika insan adam kadın çocuk ' +
  'anne baba kardeş arkadaş ev okul kitap masa kapı pencere su ekmek yemek çay para iş hayat dünya ' +
  'ülke şehir yol araba hava yer göz el kafa kalp ses söz kelime soru cevap sorun çözüm fikir bilgi ' +
  'haber yazı mektup telefon sistem proje ders sınav öğrenci öğretmen takım oyun müzik film resim ' +
  'renk ışık gece sabah akşam bugün yarın dün şimdi hemen belki hiç hep bazı bütün başka diğer aynı ' +
  'farklı önemli mümkün gerekli doğru yanlış kolay zor hızlı yavaş uzun kısa sıcak soğuk açık kapalı ' +
  'dolu boş ilk son orta yüksek düşük fazla kim nasıl neden nerede hangi kaç olmak etmek yapmak gelmek ' +
  'gitmek almak vermek görmek bilmek istemek söylemek demek bakmak kalmak durmak başlamak bitirmek ' +
  'okumak yazmak anlamak düşünmek çalışmak yaşamak sevmek bulmak koymak çıkmak girmek kullanmak ' +
  'beklemek konuşmak oynamak ' +
  'bile ise veya ile onun şey kendi bunu hala artık tüm çünkü üzerinde karşı sadece birlikte ' +
  'içinde arasında yani kez sanki fakat ancak neredeyse özellikle tekrar yine mutlaka asla'
).split(' ');

module.exports = { WORDS };
