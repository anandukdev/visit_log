import React from 'react';
import { Pressable, TextInput } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import App from '../App';

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: () => () => {},
}));
jest.mock('@react-native-async-storage/async-storage', () => {
  const data: Record<string, string> = {};
  return {
    createAsyncStorage: () => ({
      getAllKeys: async () => Object.keys(data),
      getMany: async () => data,
      setItem: async (k: string, v: string) => {
        data[k] = v;
      },
    }),
  };
});

test('log a visit offline and see it again after remount', async () => {
  let app!: ReactTestRenderer;
  const mount = () =>
    act(async () => {
      app = create(<App />);
    });
  const press = async (label: string) => {
    const button = app.root
      .findAllByType(Pressable)
      .find(p => p.findAll(n => n.props.children === label).length);
    await act(async () => {
      button!.props.onPress();
    });
  };
  await mount();
  await press('+  Log a visit');
  await press('Save visit');
  expect(JSON.stringify(app.toJSON())).toContain('Enter a shop name');
  await act(async () => {
    app.root.findAllByType(TextInput)[0].props.onChangeText('Corner store');
  });
  await press('No sale');
  await press('Save visit');
  await act(async () => app.unmount());
  await mount();
  expect(JSON.stringify(app.toJSON())).toContain('Corner store');
  expect(JSON.stringify(app.toJSON())).toContain('Pending');
  await act(async () => app.unmount());
});
