'use client';
import dynamic from 'next/dynamic';
import { Poster } from './Poster';

// three.js touches the GPU and workers, so none of it is rendered on the server
export const Stage = dynamic(() => import('./StudioView'), { ssr: false, loading: () => <Poster /> });
