import { redirect } from "next/navigation";

// Ancienne adresse : la page vit maintenant dans Ressources.
export default function Moved() {
  redirect("/ressources?onglet=acces");
}
