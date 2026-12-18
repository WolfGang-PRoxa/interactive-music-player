/**
 * LocalFilePlayer — Gestion des fichiers audio locaux et des dossiers-playlists.
 */

import fs from 'fs';
import path from 'path';
import * as config from '../config';

class LocalFilePlayer {
  /**
   * Vérifie si un chemin est un fichier audio supporté.
   */
  static isAudioFile(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return config.supportedExtensions.includes(ext);
  }

  /**
   * Scanne un dossier pour trouver tous les fichiers audio.
   * @param dirPath - Chemin du dossier
   * @param recursive - Scanner les sous-dossiers
   * @returns Liste des chemins absolus des fichiers audio
   */
  static scanDirectory(dirPath: string, recursive: boolean = true): string[] {
    const resolvedPath = path.resolve(dirPath);

    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`The folder does not exist: ${resolvedPath}`);
    }

    const stat = fs.statSync(resolvedPath);
    if (!stat.isDirectory()) {
      // C'est un fichier unique
      if (LocalFilePlayer.isAudioFile(resolvedPath)) {
        return [resolvedPath];
      }
      throw new Error(`The file is not a supported audio format: ${path.basename(resolvedPath)}`);
    }

    const audioFiles = [];
    const entries = fs.readdirSync(resolvedPath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(resolvedPath, entry.name);

      if (entry.isFile() && LocalFilePlayer.isAudioFile(fullPath)) {
        audioFiles.push(fullPath);
      } else if (entry.isDirectory() && recursive) {
        audioFiles.push(...LocalFilePlayer.scanDirectory(fullPath, true));
      }
    }

    // Trier par nom
    audioFiles.sort((a, b) => path.basename(a).localeCompare(path.basename(b)));

    return audioFiles;
  }

  /**
   * Mélange un tableau (Fisher-Yates shuffle).
   * @returns Le tableau mélangé (in-place)
   */
  static shuffle<T>(array: T[]): T[] {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
  }

  /**
   * Extrait un nom lisible depuis un chemin de fichier.
   * @returns Nom du fichier sans extension
   */
  static getTrackName(filePath: string): string {
    return path.basename(filePath, path.extname(filePath));
  }

  /**
   * Récupère les métadonnées basiques d'un fichier audio.
   */
  static getTrackInfo(filePath: string): { title: string; path: string; duration: null; source: 'local' } {
    return {
      title: LocalFilePlayer.getTrackName(filePath),
      path: filePath,
      duration: null, // Pourrait être implémenté avec ffprobe
      source: 'local',
    };
  }
}

export default LocalFilePlayer;
