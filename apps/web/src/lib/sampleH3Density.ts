import { latLngToRes7Cell, type WebH3DensityRow } from "@second-home/shared";

function hexAt(lat: number, lng: number): string {
  return latLngToRes7Cell(lat, lng);
}

/**
 * K-anonymous (>= 2 households per H3 res-7 cell) preview dataset used only
 * when NEXT_PUBLIC_SUPABASE_URL is not configured in local dev or CI.
 */
export const SAMPLE_WEB_H3_DENSITY_ROWS: readonly WebH3DensityRow[] = [
  // Medical Center / Huebner corridor
  { h3_index_res7: hexAt(29.5124, -98.5742), hometown_district: "Ahmedabad", household_count: 11 },
  { h3_index_res7: hexAt(29.5124, -98.5742), hometown_district: "Vadodara", household_count: 7 },
  { h3_index_res7: hexAt(29.5124, -98.5742), hometown_district: "Surat", household_count: 5 },
  { h3_index_res7: hexAt(29.532, -98.589), hometown_district: "Anand", household_count: 4 },
  { h3_index_res7: hexAt(29.532, -98.589), hometown_district: "Ahmedabad", household_count: 6 },

  // Stone Oak
  { h3_index_res7: hexAt(29.6472, -98.4864), hometown_district: "Vadodara", household_count: 9 },
  { h3_index_res7: hexAt(29.6472, -98.4864), hometown_district: "Ahmedabad", household_count: 8 },
  { h3_index_res7: hexAt(29.6472, -98.4864), hometown_district: "Rajkot", household_count: 4 },
  { h3_index_res7: hexAt(29.628, -98.498), hometown_district: "Surat", household_count: 6 },
  { h3_index_res7: hexAt(29.628, -98.498), hometown_district: "Gandhinagar", household_count: 3 },

  // Northwest San Antonio / UTSA / La Cantera
  { h3_index_res7: hexAt(29.5562, -98.6684), hometown_district: "Ahmedabad", household_count: 7 },
  { h3_index_res7: hexAt(29.5562, -98.6684), hometown_district: "Surat", household_count: 5 },
  { h3_index_res7: hexAt(29.575, -98.625), hometown_district: "Vadodara", household_count: 4 },
  { h3_index_res7: hexAt(29.575, -98.625), hometown_district: "Anand", household_count: 3 },

  // Alamo Ranch
  { h3_index_res7: hexAt(29.4928, -98.7115), hometown_district: "Surat", household_count: 7 },
  { h3_index_res7: hexAt(29.4928, -98.7115), hometown_district: "Ahmedabad", household_count: 4 },
  { h3_index_res7: hexAt(29.4928, -98.7115), hometown_district: "Rajkot", household_count: 3 },

  // Leon Valley
  { h3_index_res7: hexAt(29.4955, -98.6186), hometown_district: "Anand", household_count: 5 },
  { h3_index_res7: hexAt(29.4955, -98.6186), hometown_district: "Ahmedabad", household_count: 3 },

  // Boerne
  { h3_index_res7: hexAt(29.7947, -98.732), hometown_district: "Vadodara", household_count: 3 },
  { h3_index_res7: hexAt(29.7947, -98.732), hometown_district: "Gandhinagar", household_count: 2 },

  // Schertz / Cibolo
  { h3_index_res7: hexAt(29.5522, -98.2697), hometown_district: "Ahmedabad", household_count: 4 },
  { h3_index_res7: hexAt(29.5522, -98.2697), hometown_district: "Surat", household_count: 2 },
];
