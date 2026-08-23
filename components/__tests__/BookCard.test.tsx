import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { BookCard } from '../BookCard';
import { router } from 'expo-router';

const mockColors = {
  primary: '#10B981',
  accent: '#F59E0B',
  background: '#041D17',
  surface: '#052A21',
  card: '#06352A',
  cardShadow: 'rgba(0,0,0,0.3)',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.1)',
  error: '#EF4444',
  success: '#10B981',
  gradientLight: '#074536',
};

const mockBook = {
  id: '1',
  title: 'Test Book',
  author: 'Test Author',
  price: 500,
  originalPrice: 1000,
  condition: 'Like New',
  imageUri: 'https://example.com/image.jpg',
  sellerName: 'John Doe',
  sellerLocation: 'Kathmandu',
  isSold: false,
  isSoftcopy: false,
};

describe('BookCard', () => {
  it('renders book information correctly', () => {
    const { getByText } = render(
      <BookCard book={mockBook as any} colors={mockColors as any} />
    );

    expect(getByText('Test Book')).toBeTruthy();
    expect(getByText('John Doe')).toBeTruthy();
    expect(getByText('Rs. 500')).toBeTruthy();
  });

  it('renders SOLD overlay when book is sold', () => {
    const soldBook = { ...mockBook, isSold: true };
    const { getByText } = render(
      <BookCard book={soldBook as any} colors={mockColors as any} />
    );

    expect(getByText('SOLD')).toBeTruthy();
  });

  it('navigates to book detail on press', () => {
    const { getByText } = render(
      <BookCard book={mockBook as any} colors={mockColors as any} />
    );

    fireEvent.press(getByText('Test Book'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/book/[id]',
      params: { id: '1' },
    });
  });

  it('renders discount percentage when original price is higher', () => {
    const { getByText } = render(
      <BookCard book={mockBook as any} colors={mockColors as any} />
    );

    // (1000 - 500) / 1000 * 100 = 50%
    expect(getByText('50%')).toBeTruthy();
  });

  it('renders "Unlock for Free" for softcopy with price <= 1', () => {
    const freeSoftcopy = { ...mockBook, isSoftcopy: true, price: 1 };
    const { getByText } = render(
      <BookCard book={freeSoftcopy as any} colors={mockColors as any} />
    );

    expect(getByText('Unlock for Free')).toBeTruthy();
  });

  it('handles missing author gracefully', () => {
    const noAuthorBook = { ...mockBook, author: null };
    const { getByText } = render(
      <BookCard book={noAuthorBook as any} colors={mockColors as any} />
    );

    expect(getByText('Test Book')).toBeTruthy();
    // In BookCard.tsx, it renders `book.author || ""`
    // So we don't expect specific "Unknown" text if it's not implemented that way.
  });
});
