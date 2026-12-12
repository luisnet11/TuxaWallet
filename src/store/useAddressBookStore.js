import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { isAddress, getAddress } from 'viem';

export const useAddressBookStore = create(
  persist(
    (set, get) => ({
      contacts: [],

      // Añadir un contacto (Aplica checksum EIP-55)
      addContact: (contact) => {
        const { contacts } = get();
        
        // Validar dirección
        if (!isAddress(contact.address)) {
          throw new Error('Dirección EVM inválida.');
        }
        
        // Normalizar con checksum
        const normalizedAddress = getAddress(contact.address);

        // Evitar duplicados
        if (contacts.some(c => c.address.toLowerCase() === normalizedAddress.toLowerCase())) {
          throw new Error('Esta dirección ya está en tu libreta.');
        }

        const newContact = {
          id: crypto.randomUUID(),
          label: contact.label.trim() || 'Sin nombre',
          address: normalizedAddress,
          note: contact.note?.trim() || '',
          isFavorite: contact.isFavorite || false,
        };

        set({ contacts: [newContact, ...contacts] });
        return newContact;
      },

      // Actualizar un contacto existente
      updateContact: (id, updatedData) => {
        const { contacts } = get();
        const normalizedAddress = updatedData.address ? getAddress(updatedData.address) : undefined;

        set({
          contacts: contacts.map((c) => 
            c.id === id ? { ...c, ...updatedData, address: normalizedAddress || c.address } : c
          )
        });
      },

      // Eliminar un contacto
      removeContact: (id) => {
        set({ contacts: get().contacts.filter((c) => c.id !== id) });
      },

      // Alternar Favorito
      toggleFavorite: (id) => {
        set({
          contacts: get().contacts.map((c) => 
            c.id === id ? { ...c, isFavorite: !c.isFavorite } : c
          )
        });
      },

      // ← NUEVO: Restaura contactos desde un respaldo con merge por dirección.
      // - Atómico: un único set() al final (no deja estado a medias).
      // - Dedupe por dirección (case-insensitive): no duplica si ya existe.
      // - Conserva contactos locales previos (no sobrescribe).
      // - Ignora entradas inválidas sin romper el flujo (defensivo).
      restoreContacts: (incomingContacts) => {
        if (!Array.isArray(incomingContacts) || incomingContacts.length === 0) {
          return;
        }
        const { contacts } = get();
        const merged = [...contacts];
        incomingContacts.forEach((c) => {
          // Ignorar entradas inválidas (no lanzar, no abortar el restore)
          if (!c || typeof c !== 'object' || !isAddress(c.address)) return;
          const normalized = getAddress(c.address);
          const exists = merged.some(
            (m) => m.address.toLowerCase() === normalized.toLowerCase()
          );
          if (!exists) {
            merged.push({
              id: (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
                ? crypto.randomUUID()
                : `contact-${Date.now()}-${Math.random().toString(36).slice(2)}`,
              label: ((c.label || 'Sin nombre') + '').trim() || 'Sin nombre',
              address: normalized,
              note: ((c.note || '') + '').trim(),
              isFavorite: !!c.isFavorite,
            });
          }
        });
        set({ contacts: merged }); // ← único set → atómico
      },
    }),
    {
      name: 'tuxawallet-addressbook',
      storage: createJSONStorage(() => localStorage),
    }
  )
);
