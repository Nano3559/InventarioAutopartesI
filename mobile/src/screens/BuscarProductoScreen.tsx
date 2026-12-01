import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, DrawerActions } from '@react-navigation/native';
import ScannerScreen from './ScannerScreen';
import { colors } from '../theme';
import { Header } from '../components';

/**
 * Pantalla de búsqueda de producto en móvil: consulta únicamente por código de
 * barras mediante `ScannerScreen` embebido.
 */
export default function BuscarProductoScreen() {
  const navigation = useNavigation();

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <Header
        title="Buscar Producto"
        subtitle="Por código de barras"
        onMenuPress={() => navigation.dispatch(DrawerActions.openDrawer())}
      />

      <ScannerScreen embebido />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
});
