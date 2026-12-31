// Everything you may want to change lives in this file.
// Edit it, commit and push: the QR code keeps working.
export const CONFIG = {
  // Handwritten greeting above the tree. '' = hidden.
  TITLE: 'Шинэ жилийн мэнд',

  // Who the tree is for, shown under the greeting. '' = hidden.
  TO: '',

  // Number that lights up inside the blue gift.
  YEAR: '2027',

  // Words for each gift, shown when it opens. \n = new line, '' = no words.
  MESSAGES: {
    flowers: 'Өвлийн дундаас\nчамдаа хавар илгээлээ.',
    heart: 'Чи бол миний\nхамгийн үнэтэй бэлэг.',
    globe: 'Гарт багтах жижигхэн өвөл.\nДарвал цас бударна.',
    fireworks: 'Ирэх жил чинь\nгэрэл гэгээтэй байг.',
    lights: 'Нэг хүсэл бодоод\nмодоо дараарай.',
  },

  // Small lines under the tree.
  HINT: 'Бэлгээ дарж нээгээрэй',
  ALL_OPENED: 'Бүх бэлгээ нээлээ',

  // Sound on or off (true / false).
  MUSIC: true,

  // Song that starts together with the tree. Phones only allow sound after a
  // tap, so the page first waits for one. '' = no song, a small music box
  // plays while gifts open instead.
  SONG: './assets/song.m4a',
  SONG_NAME: 'Дуу: Sia, Snowman',
  START: 'Дарж эхлүүлээрэй',
};
