import { createContext, useContext } from 'react';

// What the first two sections share: the 3D room behind them (`room`, a ref that holds the scene
// from src/three/room.js once it is drawn), how far it is (`deck` and `crate`: 'flat', 'deep' or
// 'none'), the record picked in the crate, and the one that lies on the turntable.
export const RoomContext = createContext(null);
export const useRoom = () => useContext(RoomContext);
