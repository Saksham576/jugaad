// Hand-built city packs. Times are minutes after midnight, closed days are 0 = Sunday.
// sure: true means hours and fee came from a source listed in DATA-SOURCES.md (checked 1 January 2027).
// sure: false means the numbers are our estimate, and the page says so.
const h = (a, b = 0) => a * 60 + b;
const p = (id, name, lat, lon, open, close, dur, fee, must, tags, x = {}) =>
  ({ id, name, lat, lon, open, close, dur, fee, must, tags, closed: [], indoor: false, sure: true, ...x });

export const INTERESTS = ['History', 'Food', 'Markets', 'Art', 'Nature', 'Temples', 'Science'];

export const CITIES = {
  jaipur: {
    name: 'Jaipur', local: 'जयपुर',
    gate: { name: 'Jaipur Junction', lat: 26.9196, lon: 75.788 },
    stays: [
      { name: 'Simple room near Sindhi Camp', lat: 26.9225, lon: 75.8, night: 1100 },
      { name: 'Mid-range stay in Bani Park', lat: 26.9305, lon: 75.795, night: 2600 },
      { name: 'Heritage haveli near the old city', lat: 26.932, lon: 75.817, night: 6500 },
    ],
    food: 650,
    places: [
      p('amber', 'Amber Fort', 26.9855, 75.8513, h(8), h(17, 30), 150, 200, 10, ['History', 'Art']),
      p('hawa', 'Hawa Mahal', 26.9239, 75.8267, h(9), h(18, 30), 50, 100, 9, ['History']),
      p('jantar', 'Jantar Mantar', 26.9248, 75.8246, h(9), h(19), 60, 100, 8, ['History', 'Science']),
      p('palace', 'City Palace', 26.9258, 75.8237, h(9, 30), h(18, 30), 90, 400, 8, ['History', 'Art'], { indoor: true }),
      p('nahar', 'Nahargarh Fort', 26.9373, 75.8155, h(10), h(22), 90, 100, 8, ['History', 'Nature'], { best: [h(16), h(18)], note: 'Good at sunset' }),
      p('albert', 'Albert Hall Museum', 26.9117, 75.8195, h(9), h(20), 75, 100, 7, ['History', 'Art'], { indoor: true }),
      p('jal', 'Jal Mahal viewpoint', 26.9535, 75.8462, h(6), h(21), 25, 0, 5, ['Nature']),
      p('jaigarh', 'Jaigarh Fort', 26.9809, 75.8456, h(9), h(16, 30), 75, 150, 5, ['History'], { sure: false }),
      p('birla', 'Birla Mandir', 26.8922, 75.8155, h(8), h(20), 40, 0, 5, ['Temples'], { indoor: true, sure: false }),
      p('galta', 'Galtaji temple', 26.9167, 75.8583, h(7), h(18), 60, 0, 5, ['Temples', 'Nature'], { sure: false }),
      p('gaitor', 'Gaitor cenotaphs', 26.9407, 75.8262, h(9, 30), h(17), 45, 50, 4, ['History', 'Art'], { sure: false }),
      p('patrika', 'Patrika Gate', 26.8412, 75.7998, h(6), h(21), 35, 0, 6, ['Art'], { sure: false }),
      p('johari', 'Johari Bazaar', 26.919, 75.826, h(11), h(20, 30), 75, 0, 6, ['Markets', 'Food'], { sure: false, closed: [0] }),
      p('bapu', 'Bapu Bazaar', 26.9157, 75.82, h(11), h(21), 60, 0, 5, ['Markets'], { sure: false, closed: [0] }),
      p('anokhi', 'Anokhi Museum of Hand Printing', 26.9893, 75.8527, h(10, 30), h(17), 60, 30, 5, ['Art'], { indoor: true, closed: [1] }),
      p('panna', 'Panna Meena stepwell', 26.9888, 75.853, h(7), h(18), 25, 0, 5, ['History', 'Art'], { sure: false }),
      p('chokhi', 'Chokhi Dhani village dinner', 26.7668, 75.836, h(17), h(22, 30), 150, 900, 6, ['Food', 'Art'], { best: [h(18), h(20)], dinner: true }),
      p('kanak', 'Kanak Vrindavan garden', 26.9555, 75.847, h(8), h(17), 40, 50, 4, ['Nature', 'Temples'], { sure: false }),
      p('masala', 'Masala Chowk food court', 26.9125, 75.818, h(10), h(22), 50, 150, 5, ['Food'], { sure: false }),
      p('govind', 'Govind Dev Ji temple', 26.9286, 75.8237, h(17, 30), h(20, 30), 40, 0, 5, ['Temples'], { indoor: true, sure: false }),
      p('sisodia', 'Sisodia Rani garden', 26.8936, 75.857, h(8), h(17), 45, 50, 4, ['Nature', 'History'], { sure: false }),
      p('isarlat', 'Isarlat tower', 26.9243, 75.8195, h(9, 30), h(16, 30), 30, 50, 4, ['History'], { sure: false }),
      p('jkk', 'Jawahar Kala Kendra', 26.8798, 75.8085, h(10), h(20), 60, 0, 4, ['Art'], { indoor: true, sure: false }),
    ],
  },
  mumbai: {
    name: 'Mumbai', local: 'मुंबई',
    gate: { name: 'Mumbai Central', lat: 18.9696, lon: 72.8194 },
    stays: [
      { name: 'Hostel bed or simple room in Fort', lat: 18.938, lon: 72.836, night: 1400 },
      { name: 'Mid-range stay in Colaba', lat: 18.919, lon: 72.829, night: 4200 },
      { name: 'Sea-facing hotel on Marine Drive', lat: 18.936, lon: 72.8235, night: 9500 },
    ],
    food: 800,
    places: [
      p('gateway', 'Gateway of India', 18.922, 72.8347, h(6), h(23), 40, 0, 9, ['History']),
      p('elephanta', 'Elephanta Caves by ferry', 18.9217, 72.835, h(9), h(17), 300, 300, 8, ['History', 'Art'], { closed: [1], last: h(12), note: 'Ferry both ways included' }),
      p('csmvs', 'CSMVS museum', 18.9269, 72.8327, h(10, 15), h(18), 120, 150, 9, ['History', 'Art'], { indoor: true }),
      p('marine', 'Marine Drive', 18.943, 72.823, h(5), h(23, 30), 60, 0, 9, ['Nature'], { best: [h(16, 45), h(18, 15)], note: 'Good at sunset' }),
      p('csmt', 'CSMT station building', 18.9398, 72.8355, h(6), h(23), 30, 0, 7, ['History', 'Art']),
      p('ngma', 'National Gallery of Modern Art', 18.9256, 72.8317, h(10), h(17), 75, 20, 6, ['Art'], { indoor: true, closed: [1] }),
      p('jehangir', 'Jehangir Art Gallery', 18.9275, 72.8317, h(11), h(19), 45, 0, 6, ['Art'], { indoor: true, sure: false }),
      p('crawford', 'Crawford Market', 18.9474, 72.8345, h(11), h(20), 60, 0, 6, ['Markets', 'Food'], { closed: [0], sure: false }),
      p('causeway', 'Colaba Causeway', 18.917, 72.827, h(9), h(22), 75, 0, 6, ['Markets', 'Food']),
      p('mani', 'Mani Bhavan Gandhi museum', 18.9597, 72.8112, h(9, 30), h(18), 60, 0, 6, ['History'], { indoor: true, closed: [1] }),
      p('hanging', 'Hanging Gardens', 18.9567, 72.805, h(6), h(21), 40, 0, 4, ['Nature'], { sure: false }),
      p('banganga', 'Banganga Tank', 18.9455, 72.7935, h(7), h(20), 40, 0, 5, ['History', 'Temples'], { sure: false }),
      p('haji', 'Haji Ali Dargah', 18.9827, 72.8089, h(5, 30), h(22), 60, 0, 7, ['Temples']),
      p('siddhi', 'Siddhivinayak Temple', 19.0169, 72.8303, h(5, 30), h(21, 50), 60, 0, 7, ['Temples'], { indoor: true }),
      p('bdl', 'Dr Bhau Daji Lad Museum', 18.979, 72.8349, h(10), h(18), 75, 100, 6, ['History', 'Art'], { indoor: true, closed: [3] }),
      p('nsc', 'Nehru Science Centre', 18.9905, 72.818, h(10), h(18), 120, 70, 6, ['Science'], { indoor: true }),
      p('chowpatty', 'Girgaon Chowpatty snacks', 18.9543, 72.813, h(12), h(23), 50, 150, 6, ['Food', 'Nature'], { best: [h(17), h(20)], sure: false }),
      p('bandra', 'Bandra Fort and Bandstand', 19.0418, 72.819, h(6), h(20), 60, 0, 6, ['Nature', 'History'], { best: [h(16, 30), h(18, 15)], sure: false }),
      p('kanheri', 'Kanheri Caves', 19.2058, 72.9069, h(9, 30), h(17, 30), 180, 90, 6, ['History', 'Nature'], { closed: [1] }),
      p('juhu', 'Juhu Beach', 19.0988, 72.8265, h(5), h(23, 30), 60, 0, 5, ['Nature', 'Food'], { best: [h(16, 45), h(18, 30)] }),
    ],
  },
};
