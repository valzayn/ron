import Phaser from 'phaser';
import { GameScene } from './GameScene';

/** Телефон/планшет: canvas растягивается ровно на доступную область. */
function isCoarsePointer(): boolean {
  if (new URLSearchParams(window.location.search).get('touch') === '1') return true;
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}

export function createGame(parent: string): Phaser.Game {
  const touch = isCoarsePointer();

  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
    parent,
    // На телефоне стартовый размер равен окну, дальше Phaser сам
    // подстраивается под поворот экрана и адресную строку.
    width: touch ? window.innerWidth : 960,
    height: touch ? window.innerHeight : 640,
    backgroundColor: '#0f172a',
    physics: {
      default: 'arcade',
    },
    // Джойстик + огонь + действие + смена оружия могут жить одновременно.
    input: {
      activePointers: 5,
    },
    scene: [GameScene],
    scale: {
      mode: touch ? Phaser.Scale.RESIZE : Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
  };

  return new Phaser.Game(config);
}
