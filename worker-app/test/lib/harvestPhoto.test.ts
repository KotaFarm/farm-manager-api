import { photoReadNote } from '../../src/lib/harvestPhoto';

test('says what the photo filled in and what is left', () => {
  expect(photoReadNote({ kg: 8.4, cropId: '2' }, 'Guava')).toEqual({ tone: 'info', text: 'From the photo: Guava, 8.4 kg. Check it before saving.' });
  expect(photoReadNote({ kg: null, cropId: '2' }, 'Guava')).toEqual({ tone: 'info', text: 'From the photo: Guava. Check it before saving. Type the weight.' });
  expect(photoReadNote({ kg: 3, cropId: null }, null)).toEqual({ tone: 'info', text: 'From the photo: 3 kg. Check it before saving. Pick the crop.' });
  expect(photoReadNote({ kg: null, cropId: null }, null)).toEqual({ tone: 'warn', text: 'Couldn’t read the scale or the crop. Fill them in.' });
});
