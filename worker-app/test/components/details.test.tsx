import { render, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { Details, EditSheet, isDriveLink } from '../../src/components/records';

const signed = 'https://api/v1/photos?p=1/h/a.jpg&e=1&s=x';
const drive = 'https://drive.google.com/file/d/abc/view';

describe('read-only record view', () => {
  test('photos first; a Google Drive photo is a link that opens it; empty details are left out', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await render(<Details photos={[signed, drive]} rows={[['Date', '1 Dec'], ['Grade', null]]} note="Tender" by="By Ramesh" />);
    expect(screen.getByLabelText('Photo')).toBeOnTheScreen();
    expect(screen.getByText('Date')).toBeOnTheScreen();
    expect(screen.queryByText('Grade')).toBeNull();
    expect(screen.getByText('Tender')).toBeOnTheScreen();
    expect(screen.getByText('By Ramesh')).toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Open photo 1 in Google Drive' }));
    expect(open).toHaveBeenCalledWith(drive);
    expect(screen.getByText('Photo in Google Drive')).toBeOnTheScreen();
  });

  test('several Drive photos are numbered; no photos, note or who', async () => {
    const { rerender } = await render(<Details photos={[drive, `${drive}2`]} rows={[]} />);
    expect(screen.getByText('Photo 2 in Google Drive')).toBeOnTheScreen();
    await rerender(<Details rows={[['Date', '1 Dec']]} />);
    expect(screen.queryByTestId('detail-photos')).toBeNull();
  });

  test('isDriveLink only matches Google Drive pages', () => {
    expect(isDriveLink(drive)).toBe(true);
    expect(isDriveLink(signed)).toBe(false);
  });

  test('the sheet shows a pencil only when it can switch to editing', async () => {
    const onEdit = jest.fn();
    const { rerender } = await render(<EditSheet visible title="Okra" onClose={jest.fn()} onEdit={onEdit}>{null}</EditSheet>);
    await userEvent.setup().press(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalled();
    await rerender(<EditSheet visible title="Okra" onClose={jest.fn()}>{null}</EditSheet>);
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});
