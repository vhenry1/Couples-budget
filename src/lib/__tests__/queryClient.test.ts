import { focusManager } from '@tanstack/react-query';
import { wireAppFocus } from '../queryClient';

it('refetches when the app comes back to the foreground', () => {
  let listener: (s: string) => void = () => {};
  const appState = { addEventListener: jest.fn((_e: string, l: (s: string) => void) => { listener = l; return { remove: jest.fn() }; }) };
  const spy = jest.spyOn(focusManager, 'setFocused');
  wireAppFocus(appState as any);
  listener('background');
  expect(spy).toHaveBeenLastCalledWith(false);
  listener('active');
  expect(spy).toHaveBeenLastCalledWith(true);
});
