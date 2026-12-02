import { SalesAndCustomers } from '../components/SalesAndCustomers';

/** More → Farm setup → Customers: the buyer list, which rarely changes. */
export default function CustomersScreen() {
  return <SalesAndCustomers view="customers" />;
}
